import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFigmaStub, makeStubNode, attachChild } from './__mocks__/figma';
import { SEED_PAGE_NAME } from '../src/main/constants';

function connectorNode(id: string) {
  return makeStubNode('CONNECTOR', id, id);
}

function defineConnectorEndpointSetters(
  connector: ReturnType<typeof connectorNode>,
  reparentTarget: ReturnType<typeof makeStubNode>,
): void {
  let connectorStart = { endpointNodeId: 'frame-a', magnet: 'AUTO' };
  let connectorEnd = { endpointNodeId: 'frame-b', magnet: 'AUTO' };

  Object.defineProperties(connector, {
    connectorStart: {
      get: () => connectorStart,
      set: (value) => {
        connectorStart = value;
        reparentTarget.appendChild(connector);
      },
      configurable: true,
    },
    connectorEnd: {
      get: () => connectorEnd,
      set: (value) => {
        connectorEnd = value;
        reparentTarget.appendChild(connector);
      },
      configurable: true,
    },
  });
}

function stubFigmaWithConnector(
  stub: ReturnType<typeof createFigmaStub>,
  connector: ReturnType<typeof connectorNode>,
) {
  const postMessage = vi.fn();
  Object.assign(stub.currentPage, { selection: [] });
  vi.stubGlobal('figma', {
    ...stub,
    ui: { postMessage },
    currentPage: stub.currentPage,
    // getNodeByIdAsync: connector를 반환하도록 override (P0-1: findNodeInCurrentPage fallback 제거)
    getNodeByIdAsync: vi.fn(async (id: string) => (id === connector.id ? connector : null)),
    getNodeById: vi.fn((id: string) => (id === connector.id ? connector : null)),
  });
  return { postMessage };
}

function getContainingPage(node: ReturnType<typeof makeStubNode>) {
  let cursor: ReturnType<typeof makeStubNode> | null | undefined = node;
  while (cursor) {
    if (cursor.type === 'PAGE') return cursor;
    cursor = cursor.parent;
  }
  return null;
}

describe('plugin-main set-connector-magnet — Connector parent 보정', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('magnet 변경이 Connector를 Frame 자식으로 이동시켜도 currentPage 직속으로 되돌린다', async () => {
    const stub = createFigmaStub();
    const endpointFrame = stub.createFrame();
    const connector = connectorNode('connector-1');
    attachChild(stub.currentPage, endpointFrame);
    attachChild(endpointFrame, connector);
    defineConnectorEndpointSetters(connector, endpointFrame);
    stubFigmaWithConnector(stub, connector);

    const plugin = await import('../src/main/plugin-main');
    await plugin.handleUIMessage({
      type: 'set-connector-magnet',
      connectorId: connector.id,
      endpoint: 'start',
      magnet: 'LEFT',
    });

    expect(connector.parent).toBe(stub.currentPage);
    expect(stub.currentPage.children).toContain(connector);
    expect(endpointFrame.children).not.toContain(connector);
  });

  it('SEED_PAGE에 있는 Connector는 magnet 변경 후에도 seed 페이지에 남긴다', async () => {
    const stub = createFigmaStub();
    const seedPage = stub.createPage();
    seedPage.name = SEED_PAGE_NAME;
    const seedFrame = stub.createFrame();
    const seedConnector = connectorNode('seed-connector');
    attachChild(seedPage, seedFrame);
    attachChild(seedFrame, seedConnector);
    defineConnectorEndpointSetters(seedConnector, seedFrame);
    stubFigmaWithConnector(stub, seedConnector);

    const plugin = await import('../src/main/plugin-main');
    await plugin.handleUIMessage({
      type: 'set-connector-magnet',
      connectorId: seedConnector.id,
      endpoint: 'end',
      magnet: 'RIGHT',
    });

    expect(getContainingPage(seedConnector)).toBe(seedPage);
    expect(seedConnector.parent).toBe(seedFrame);
    expect(stub.currentPage.children).not.toContain(seedConnector);
  });
});
