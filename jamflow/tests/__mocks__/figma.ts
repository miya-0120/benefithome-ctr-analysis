/**
 * Minimal Figma API stub for Vitest.
 *
 * 실제 Figma sandbox의 전체 API를 흉내내지 않는다.
 * 테스트에서 `vi.stubGlobal('figma', createFigmaStub())`로 주입해서 사용.
 */

type PluginDataStore = Map<string, string>;

export type FailOnceAsyncFn<TArgs extends unknown[], TResult> = ((
  ...args: TArgs
) => Promise<TResult>) & {
  _failOnce?: boolean;
  _failOnceError?: unknown;
};

export interface StubNode {
  id: string;
  name: string;
  type: string;
  children?: StubNode[];
  parent?: StubNode | null;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null;
  text?: {
    characters: string;
    fontName: { family: string; style: string } | symbol;
    fills: unknown[];
  };
  textBackground?: { fills: unknown[] };
  strokes?: unknown[];
  _pluginData: PluginDataStore;
  getPluginData(key: string): string;
  setPluginData(key: string, value: string): void;
  appendChild(child: StubNode): void;
  remove(): void;
  findOne?(predicate: (node: StubNode) => boolean): StubNode | null;
  findAll?(predicate: (node: StubNode) => boolean): StubNode[];
}

export interface StubPage extends StubNode {
  type: 'PAGE';
  children: StubNode[];
  loadAsync: FailOnceAsyncFn<[], void>;
  on(eventName: string, callback: (...args: unknown[]) => void): void;
  off(eventName: string, callback: (...args: unknown[]) => void): void;
}

export interface FigmaStub {
  root: { children: StubPage[] };
  currentPage: StubPage;
  _idCounter: number;
  _resetFailures(): void;
  createFrame(): StubNode;
  createPage(): StubPage;
  getNodeById(id: string): StubNode | null;
  getNodeByIdAsync: FailOnceAsyncFn<[id: string], StubNode | null>;
  loadAllPagesAsync: FailOnceAsyncFn<[], void>;
  notify(msg: string, opts?: { error?: boolean; timeout?: number }): void;
  loadFontAsync(font: { family: string; style: string }): Promise<void>;
  clientStorage: {
    getAsync(key: string): Promise<unknown>;
    setAsync(key: string, value: unknown): Promise<void>;
  };
}

function makePluginDataMixin(): Pick<StubNode, '_pluginData' | 'getPluginData' | 'setPluginData'> {
  const store: PluginDataStore = new Map();
  return {
    _pluginData: store,
    getPluginData(key) {
      return store.get(key) ?? '';
    },
    setPluginData(key, value) {
      store.set(key, value);
    },
  };
}

function makeNode(type: string, id: string, name: string): StubNode {
  const node: StubNode = {
    id,
    name,
    type,
    children: [],
    parent: null,
    absoluteBoundingBox: null,
    ...makePluginDataMixin(),
    appendChild(child) {
      if (child.parent) {
        const siblings = child.parent.children;
        if (siblings) {
          const idx = siblings.indexOf(child);
          if (idx >= 0) siblings.splice(idx, 1);
        }
      }
      child.parent = node;
      node.children!.push(child);
    },
    remove() {
      if (node.parent && node.parent.children) {
        const idx = node.parent.children.indexOf(node);
        if (idx >= 0) node.parent.children.splice(idx, 1);
      }
      node.parent = null;
    },
    findOne(predicate) {
      const stack = [...(node.children ?? [])];
      while (stack.length > 0) {
        const current = stack.pop() as StubNode;
        if (predicate(current)) return current;
        if (current.children && current.children.length > 0) {
          for (let i = current.children.length - 1; i >= 0; i--) {
            stack.push(current.children[i]);
          }
        }
      }
      return null;
    },
    findAll(predicate) {
      const matches: StubNode[] = [];
      const stack = [...(node.children ?? [])];
      while (stack.length > 0) {
        const current = stack.pop() as StubNode;
        if (predicate(current)) matches.push(current);
        if (current.children && current.children.length > 0) {
          for (let i = current.children.length - 1; i >= 0; i--) {
            stack.push(current.children[i]);
          }
        }
      }
      return matches;
    },
  };

  if (type === 'CONNECTOR') {
    node.text = {
      characters: '',
      fontName: { family: 'Inter', style: 'Regular' },
      fills: [],
    };
    node.textBackground = { fills: [] };
    node.strokes = [{ type: 'SOLID', color: { r: 0.5, g: 0.5, b: 0.5 }, opacity: 1 }];
  }

  return node;
}

type PageListenerMap = Map<string, Set<(...args: unknown[]) => void>>;
const _pageListenersById = new Map<string, PageListenerMap>();

function ensurePageListeners(pageId: string): PageListenerMap {
  let listeners = _pageListenersById.get(pageId);
  if (!listeners) {
    listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    _pageListenersById.set(pageId, listeners);
  }
  return listeners;
}

function maybeThrowFailOnce(
  fn: { _failOnce?: boolean; _failOnceError?: unknown },
  fallbackMessage: string,
): void {
  if (!fn._failOnce) return;
  fn._failOnce = false;
  const error = fn._failOnceError;
  fn._failOnceError = undefined;
  if (error instanceof Error) throw error;
  if (typeof error === 'string' && error.trim().length > 0) throw new Error(error);
  throw new Error(fallbackMessage);
}

function makePage(id: string, name: string): StubPage {
  const page = makeNode('PAGE', id, name) as StubPage;
  page.loadAsync = (async () => {
    maybeThrowFailOnce(page.loadAsync, 'loadAsync failed');
  }) as FailOnceAsyncFn<[], void>;
  page.on = (eventName, callback) => {
    const listeners = ensurePageListeners(id);
    const byEvent = listeners.get(eventName) ?? new Set<(...args: unknown[]) => void>();
    byEvent.add(callback);
    listeners.set(eventName, byEvent);
  };
  page.off = (eventName, callback) => {
    const listeners = ensurePageListeners(id);
    const byEvent = listeners.get(eventName);
    if (!byEvent) return;
    byEvent.delete(callback);
    if (byEvent.size === 0) listeners.delete(eventName);
  };
  return page;
}

export function createFigmaStub(): FigmaStub {
  _pageListenersById.clear();
  const nodes = new Map<string, StubNode>();

  const firstPage = makePage('page-1', 'Page 1');
  nodes.set(firstPage.id, firstPage);

  const root = { children: [firstPage] };
  const getNodeByIdAsync = (async (id: string) => {
    maybeThrowFailOnce(getNodeByIdAsync, 'getNodeByIdAsync failed');
    return nodes.get(id) ?? null;
  }) as FailOnceAsyncFn<[id: string], StubNode | null>;
  const loadAllPagesAsync = (async () => {
    maybeThrowFailOnce(loadAllPagesAsync, 'loadAllPagesAsync failed');
  }) as FailOnceAsyncFn<[], void>;

  const stub: FigmaStub = {
    root,
    currentPage: firstPage,
    _idCounter: 100,
    _resetFailures() {
      getNodeByIdAsync._failOnce = false;
      getNodeByIdAsync._failOnceError = undefined;
      loadAllPagesAsync._failOnce = false;
      loadAllPagesAsync._failOnceError = undefined;
      for (const page of root.children) {
        page.loadAsync._failOnce = false;
        page.loadAsync._failOnceError = undefined;
      }
    },
    createFrame() {
      const id = `frame-${++stub._idCounter}`;
      const n = makeNode('FRAME', id, 'Frame');
      nodes.set(id, n);
      return n;
    },
    createPage() {
      const id = `page-${++stub._idCounter}`;
      const page = makePage(id, 'Page');
      nodes.set(id, page);
      root.children.push(page);
      return page;
    },
    getNodeById(id) {
      return nodes.get(id) ?? null;
    },
    getNodeByIdAsync,
    loadAllPagesAsync,
    notify() {
      /* noop */
    },
    async loadFontAsync(_font) {
      /* noop */
    },
    clientStorage: {
      async getAsync(_key) {
        return null;
      },
      async setAsync(_key, _value) {
        /* noop */
      },
    },
  };

  return stub;
}

export function emitCurrentPageEvent(
  page: StubPage,
  eventName: string,
  ...args: unknown[]
): void {
  const listeners = _pageListenersById.get(page.id);
  const byEvent = listeners?.get(eventName);
  if (!byEvent || byEvent.size === 0) return;
  for (const callback of byEvent) {
    callback(...args);
  }
}

/** 페이지에 자식 노드를 추가하는 헬퍼 (테스트 세팅용). */
export function attachChild(parent: StubNode, child: StubNode): void {
  parent.appendChild(child);
}

/** 임의 타입 노드 생성 헬퍼 (테스트 세팅용). */
export function makeStubNode(type: string, id: string, name = type): StubNode {
  return makeNode(type, id, name);
}
