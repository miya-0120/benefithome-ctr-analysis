import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachChild, createFigmaStub, makeStubNode, type StubNode, type FailOnceAsyncFn } from './__mocks__/figma';
import { PLUGIN_DATA_LINE_V2_KEY } from '../src/shared/types';

function collectNodeFromPages(rootPages: readonly StubNode[], nodeId: string): StubNode | null {
  for (const page of rootPages) {
    if (page.id === nodeId) return page;
    const stack = [...(page.children ?? [])];
    while (stack.length > 0) {
      const current = stack.pop() as StubNode;
      if (current.id === nodeId) return current;
      if (current.children && current.children.length > 0) {
        for (let i = current.children.length - 1; i >= 0; i--) {
          stack.push(current.children[i]);
        }
      }
    }
  }
  return null;
}

function legacyLineDataJson(connectorId: string, legacyLabelNodeId: string): string {
  return JSON.stringify({
    pluginId: 'jamflow',
    version: '1.1.0',
    _complete: true,
    presetId: 'default',
    fromNodeId: 'frame-a',
    toNodeId: 'frame-b',
    label: {
      enabled: true,
      text: 'legacy label',
      nodeId: legacyLabelNodeId,
    },
    nodeIds: {
      connector: connectorId,
      label: legacyLabelNodeId,
    },
    overrides: {
      label: 'legacy label',
    },
  });
}

async function loadControllerForMigration() {
  vi.resetModules();
  const stub = createFigmaStub();
  const postMessage = vi.fn();

  const getNodeById = vi.fn((id: string) => collectNodeFromPages(stub.root.children, id));
  const getNodeByIdAsync = vi.fn(async (id: string) => collectNodeFromPages(stub.root.children, id)) as unknown as FailOnceAsyncFn<[id: string], StubNode | null>;
  getNodeByIdAsync._failOnce = false;
  getNodeByIdAsync._failOnceError = undefined;

  Object.assign(stub, {
    getNodeById,
    getNodeByIdAsync,
  });
  Object.assign(stub.currentPage, { selection: [] });

  vi.stubGlobal('figma', {
    ...stub,
    ui: { postMessage },
    currentPage: stub.currentPage,
  });

  const controller = await import('../src/main/connect-controller');
  return { controller, stub, postMessage };
}

describe('connect-controller legacy lineData migration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('migrates legacy label node id and removes matched legacy label node', async () => {
    const { controller, stub, postMessage } = await loadControllerForMigration();
    const connector = makeStubNode('CONNECTOR', 'connector-match', 'connector-match');
    const legacyLabel = makeStubNode('TEXT', 'label-match', 'jamflow-label-legacy');
    attachChild(stub.currentPage, connector);
    attachChild(stub.currentPage, legacyLabel);

    connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, legacyLineDataJson(connector.id, legacyLabel.id));

    await controller.handleRequestLineData(connector.id);

    const migrated = JSON.parse(connector.getPluginData(PLUGIN_DATA_LINE_V2_KEY));
    expect(migrated.label.nodeId).toBeNull();
    expect(migrated.nodeIds).toEqual({ connector: connector.id });
    expect(legacyLabel.parent).toBeNull();

    const lineDataMessage = postMessage.mock.calls
      .map(([msg]) => msg)
      .find((msg) => msg.type === 'line-data');

    expect(lineDataMessage).toMatchObject({
      type: 'line-data',
      connectorId: connector.id,
      lineData: {
        nodeIds: { connector: connector.id },
        label: { nodeId: null, text: 'legacy label', enabled: true },
      },
    });
  });

  it('migrates legacy node id but preserves non-legacy reused user node', async () => {
    const { controller, stub } = await loadControllerForMigration();
    const connector = makeStubNode('CONNECTOR', 'connector-preserve', 'connector-preserve');
    const reusedUserNode = makeStubNode('FRAME', 'label-user-node', 'User Notes Frame');
    attachChild(stub.currentPage, connector);
    attachChild(stub.currentPage, reusedUserNode);

    connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, legacyLineDataJson(connector.id, reusedUserNode.id));

    await controller.handleRequestLineData(connector.id);

    const migrated = JSON.parse(connector.getPluginData(PLUGIN_DATA_LINE_V2_KEY));
    expect(migrated.label.nodeId).toBeNull();
    expect(migrated.nodeIds).toEqual({ connector: connector.id });
    expect(reusedUserNode.parent).toBe(stub.currentPage);
  });

  it('does not remove connector when legacyLabelNodeId equals connector id', async () => {
    const { controller, stub } = await loadControllerForMigration();
    const connector = makeStubNode('CONNECTOR', 'connector-self', 'connector-self');
    attachChild(stub.currentPage, connector);

    connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, legacyLineDataJson(connector.id, connector.id));

    await controller.handleRequestLineData(connector.id);

    const migrated = JSON.parse(connector.getPluginData(PLUGIN_DATA_LINE_V2_KEY));
    expect(migrated.label.nodeId).toBeNull();
    expect(migrated.nodeIds).toEqual({ connector: connector.id });
    expect(connector.parent).toBe(stub.currentPage);
  });
});
