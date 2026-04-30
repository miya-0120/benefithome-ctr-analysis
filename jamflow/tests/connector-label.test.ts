import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFigmaStub, makeStubNode } from './__mocks__/figma';
import { isLegacyLabelNode, setConnectorLabelColors, setConnectorLabelText } from '../src/main/label';

describe('connector label helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('detects legacy labels by pluginData marker', () => {
    const label = makeStubNode('FRAME', 'legacy-label', 'label');
    label.setPluginData('jamflow-label', JSON.stringify({ lineId: 'line-1' }));

    expect(isLegacyLabelNode(label as unknown as SceneNode)).toBe(true);
  });

  it('detects legacy labels by name prefix', () => {
    const label = makeStubNode('TEXT', 'legacy-text', 'jamflow-label-abc123');

    expect(isLegacyLabelNode(label as unknown as SceneNode)).toBe(true);
  });

  it('writes connector text/fills through ConnectorNode.text sublayer', async () => {
    const figmaStub = createFigmaStub();
    const loadFontAsync = vi.fn(async () => undefined);
    vi.stubGlobal('figma', {
      ...figmaStub,
      loadFontAsync,
      mixed: Symbol('mixed'),
    });

    const connector = makeStubNode('CONNECTOR', 'connector-1', 'connector-1') as unknown as ConnectorNode;

    const ok = await setConnectorLabelText(connector, '  Hello  ');
    expect(ok).toBe(true);
    expect(loadFontAsync).toHaveBeenCalled();
    expect(connector.text.characters).toBe('Hello');

    setConnectorLabelColors(connector, '#079171');
    expect(Array.isArray(connector.text.fills)).toBe(true);
    expect((connector.text.fills as Paint[])).toHaveLength(1);
  });
});
