import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachChild, createFigmaStub } from './__mocks__/figma';

async function loadNodeAccessWithStub() {
  vi.resetModules();
  const stub = createFigmaStub();
  Object.assign(stub.currentPage, { selection: [] });
  vi.stubGlobal('figma', stub);
  const nodeAccess = await import('../src/main/node-access');
  return { stub, nodeAccess };
}

describe('node-access getNodeByIdSafe', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('returns found when getNodeByIdAsync resolves a node', async () => {
    const { stub, nodeAccess } = await loadNodeAccessWithStub();
    const frame = stub.createFrame();
    attachChild(stub.currentPage, frame);

    const result = await nodeAccess.getNodeByIdSafe(frame.id);

    expect('found' in result).toBe(true);
    if ('found' in result) {
      expect(result.found.id).toBe(frame.id);
    }
  });

  it('returns unloaded when getNodeByIdAsync throws', async () => {
    const { stub, nodeAccess } = await loadNodeAccessWithStub();
    stub.getNodeByIdAsync._failOnce = true;

    const result = await nodeAccess.getNodeByIdSafe('missing-node-id');

    expect(result).toEqual({ error: 'unloaded' });
  });

  it('returns not_found when getNodeByIdAsync resolves null', async () => {
    const { nodeAccess } = await loadNodeAccessWithStub();

    // stub default: 등록되지 않은 id → null 반환
    const result = await nodeAccess.getNodeByIdSafe('missing-node-id');

    expect(result).toEqual({ error: 'not_found' });
  });

  it('does not call loadAllPagesAsync — normal flow 금지 API', async () => {
    const { stub, nodeAccess } = await loadNodeAccessWithStub();
    const frame = stub.createFrame();
    attachChild(stub.currentPage, frame);

    const loadAllPagesSpy = vi.fn(stub.loadAllPagesAsync);
    Object.assign(stub, { loadAllPagesAsync: loadAllPagesSpy });

    await nodeAccess.getNodeByIdSafe(frame.id);

    expect(loadAllPagesSpy).not.toHaveBeenCalled();
  });

  it('does not call currentPage.findOne — normal flow 금지 API', async () => {
    const { stub, nodeAccess } = await loadNodeAccessWithStub();
    const frame = stub.createFrame();
    attachChild(stub.currentPage, frame);

    const findOneSpy = vi.fn().mockImplementation(() => {
      throw new Error('currentPage.findOne must not be called in normal flow');
    });
    (stub.currentPage as Record<string, unknown>).findOne = findOneSpy;

    // getNodeByIdAsync는 정상 반환
    const getNodeByIdAsyncSpy = vi.fn().mockResolvedValue(frame);
    Object.assign(stub, { getNodeByIdAsync: getNodeByIdAsyncSpy });

    const result = await nodeAccess.getNodeByIdSafe(frame.id);

    expect('found' in result).toBe(true);
    expect(findOneSpy).not.toHaveBeenCalled();
  });
});
