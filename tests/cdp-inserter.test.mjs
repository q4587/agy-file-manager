import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildBrowserInsertExpression, buildContextScopePayload } from '../lib/cdp-inserter.mjs';

test('buildContextScopePayload handles file, directory, fileLineRange, and textBlock snippets', () => {
  const fileRes = buildContextScopePayload({
    name: 'package.json',
    uri: 'file:///ws/package.json'
  });
  assert.deepEqual(fileRes, {
    kind: 'file',
    scopeItem: { file: { absoluteUri: 'file:///ws/package.json' } },
    markdown: '[package.json](file;file:///ws/package.json)'
  });

  const dirRes = buildContextScopePayload({
    name: 'lib',
    uri: 'file:///ws/lib',
    isDirectory: true
  });
  assert.deepEqual(dirRes, {
    kind: 'directory',
    scopeItem: { directory: { absoluteUri: 'file:///ws/lib' } },
    markdown: '[lib](directory;file:///ws/lib)'
  });

  const rangeRes = buildContextScopePayload({
    name: 'index.mjs',
    uri: 'file:///ws/index.mjs',
    startLine: 10,
    endLine: 20
  });
  assert.deepEqual(rangeRes, {
    kind: 'fileLineRange',
    scopeItem: { fileLineRange: { absoluteUri: 'file:///ws/index.mjs', startLine: 9, endLine: 19 } },
    markdown: '[index.mjs#L10-20](fileLineRange;file:///ws/index.mjs#L9-19)'
  });

  const snippetWithRange = buildContextScopePayload({
    mode: 'snippet',
    name: 'index.mjs',
    uri: 'file:///ws/index.mjs',
    startLine: 5,
    endLine: 8,
    text: 'const x = 1;'
  });
  assert.deepEqual(snippetWithRange, {
    kind: 'textBlock',
    scopeItem: {
      textBlock: {
        fileLineRange: { absoluteUri: 'file:///ws/index.mjs', startLine: 4, endLine: 7 },
        content: 'const x = 1;'
      }
    },
    markdown: '[index.mjs#L5-8](textBlock;file:///ws/index.mjs#L4-7)'
  });

  const snippetLabel = buildContextScopePayload({
    mode: 'snippet',
    name: 'diff',
    text: 'fn(a)'
  });
  assert.deepEqual(snippetLabel, {
    kind: 'textBlock',
    scopeItem: {
      textBlock: {
        label: 'code_block',
        content: 'fn(a)'
      }
    },
    markdown: '[Code snippet](textBlock;label:code_block:fn%28a%29)'
  });
});

function createBrowserSandbox({ onPaste, onExecCommand } = {}) {
  const dispatched = [];
  const execCommands = [];

  class MockDataTransfer {
    constructor() {
      this._data = new Map();
    }
    setData(type, val) {
      this._data.set(type, String(val));
    }
    getData(type) {
      return this._data.get(type) ?? '';
    }
  }

  class MockClipboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.clipboardData = init.clipboardData || null;
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.defaultPrevented = false;
    }
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    }
  }

  const editable = {
    focused: false,
    focus() {
      this.focused = true;
    },
    dispatchEvent(ev) {
      dispatched.push({
        type: ev.type,
        lexical: ev.clipboardData?.getData('application/x-lexical-editor') || '',
        plain: ev.clipboardData?.getData('text/plain') || ''
      });
      if (typeof onPaste === 'function') onPaste(ev);
      return !ev.defaultPrevented;
    }
  };

  const editor = {
    _config: { namespace: 'AgentInputBox' },
    focused: false,
    focus() {
      this.focused = true;
    },
    getRootElement() {
      return editable;
    }
  };

  const box = {
    lexicalRef: { current: editor },
    getInputCardElement() {
      return { scrollIntoView() {} };
    }
  };

  const boxEl = {
    '__reactFiber$test': {
      memoizedProps: { value: { inputBoxRef: { current: box } } },
      return: null
    },
    querySelector(sel) {
      return sel === '[contenteditable="true"]' ? editable : null;
    }
  };

  const sandbox = {
    ClipboardEvent: MockClipboardEvent,
    DataTransfer: MockDataTransfer,
    document: {
      querySelector(sel) {
        return sel.includes('agent-input-box') ? boxEl : null;
      },
      execCommand(cmd, showUi, arg) {
        execCommands.push({ cmd, showUi, arg });
        return typeof onExecCommand === 'function' ? onExecCommand(cmd, arg) : true;
      }
    }
  };

  return { sandbox, dispatched, execCommands };
}

test('buildBrowserInsertExpression uses lexical-paste primary, markdown-paste fallback, then text-fallback', async () => {
  // 1. Channel A: application/x-lexical-editor
  {
    const { sandbox, dispatched } = createBrowserSandbox({
      onPaste(ev) {
        if (ev.clipboardData.getData('application/x-lexical-editor')) {
          ev.preventDefault();
        }
      }
    });
    const expr = buildBrowserInsertExpression({
      name: 'cdp-inserter.mjs',
      relPath: 'lib/cdp-inserter.mjs',
      uri: 'file:///ws/lib/cdp-inserter.mjs',
      startLine: 12,
      endLine: 34
    });
    const result = structuredClone(await vm.runInNewContext(expr, sandbox));
    assert.deepEqual(result, {
      ok: true,
      mode: 'mention',
      kind: 'fileLineRange',
      channel: 'lexical-paste',
      name: 'cdp-inserter.mjs'
    });
    assert.equal(dispatched.length, 1);
    const parsed = JSON.parse(dispatched[0].lexical);
    assert.equal(parsed.namespace, 'AgentInputBox');
    assert.equal(parsed.nodes[0].type, 'contextScopeItemMention');
    assert.deepEqual(JSON.parse(parsed.nodes[0].data.data), {
      fileLineRange: {
        absoluteUri: 'file:///ws/lib/cdp-inserter.mjs',
        startLine: 11,
        endLine: 33
      }
    });
  }

  // 2. Channel B: text/plain markdown fallback when Channel A is not handled
  {
    const { sandbox, dispatched } = createBrowserSandbox({
      onPaste(ev) {
        if (!ev.clipboardData.getData('application/x-lexical-editor') && ev.clipboardData.getData('text/plain')) {
          ev.preventDefault();
        }
      }
    });
    const expr = buildBrowserInsertExpression({
      name: 'lib',
      relPath: 'lib',
      uri: 'file:///ws/lib',
      isDirectory: true
    });
    const result = structuredClone(await vm.runInNewContext(expr, sandbox));
    assert.deepEqual(result, {
      ok: true,
      mode: 'mention',
      kind: 'directory',
      channel: 'markdown-paste',
      name: 'lib'
    });
    assert.equal(dispatched.length, 2);
    assert.equal(dispatched[1].plain, '[lib](directory;file:///ws/lib) ');
  }

  // 3. Plain-text fallback when neither paste channel intercepts
  {
    const { sandbox, dispatched, execCommands } = createBrowserSandbox({
      onPaste() {},
      onExecCommand() { return true; }
    });
    const expr = buildBrowserInsertExpression({
      name: 'app.mjs',
      relPath: 'src/app.mjs',
      uri: 'file:///ws/src/app.mjs'
    });
    const result = structuredClone(await vm.runInNewContext(expr, sandbox));
    assert.deepEqual(result, {
      ok: true,
      mode: 'text-fallback',
      name: 'app.mjs'
    });
    assert.equal(dispatched.length, 2);
    assert.deepEqual(execCommands, [{ cmd: 'insertText', showUi: false, arg: '@src/app.mjs ' }]);
  }
});
