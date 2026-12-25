// WebMCP polyfill: the imperative API Chrome ships as document.modelContext.
//
// A page registers tools with document.modelContext.registerTool(tool, {signal}) and an
// agent lists them with getTools() and runs them with executeTool(tool, input, {signal}).
// Browsers without WebMCP get this small, standards-shaped stand-in, so one page works
// in every browser: Chrome's built-in agent uses the native API, and the open agentic
// web runtime uses whichever one is installed (see webmcp-agentify.js).
//
// Shape follows https://developer.chrome.com/docs/ai/webmcp/imperative-api (Nov 2026):
//   registerTool(tool, {signal}) -> Promise<void>, throws on duplicate or empty names
//   getTools() -> Promise<descriptor[]> sorted by name, without execute
//   executeTool(toolOrName, input, {signal}) -> Promise<result>
//   waitForToolsUntil(promise), "toolchange" event
// Legacy explainer methods (provideContext, clearContext, unregisterTool) and the older
// navigator.modelContext alias are also provided, so older WebMCP pages keep working.

const ANNOTATION_KEYS = ["readOnlyHint", "consequentialHint", "untrustedContentHint", "debugging"];
const NAME_PATTERN = /^[A-Za-z][\w.-]{0,127}$/;

/** A DOMException where the platform has one, so errors match the native API. */
function domError(message, name) {
  return typeof DOMException === "function" ? new DOMException(message, name) : Object.assign(new Error(message), { name });
}

/**
 * The polyfilled model context. One per document.
 */
export class ModelContextPolyfill extends EventTarget {
  #tools = new Map();
  #waits = [];

  /** True on this stand-in; the native object has no such property. */
  get isPolyfill() {
    return true;
  }

  /**
   * Register one tool.
   *
   * :param tool: {name, description, inputSchema?, outputSchema?, annotations?, title?, execute}
   * :param options: {signal}: aborting it unregisters the tool.
   */
  async registerTool(tool, options = {}) {
    if (!tool || typeof tool !== "object") throw new TypeError("registerTool needs a tool object.");
    const { name, description, execute } = tool;
    if (typeof name !== "string" || !NAME_PATTERN.test(name)) throw new TypeError(`Invalid tool name: ${JSON.stringify(name)}`);
    if (typeof description !== "string" || !description.trim()) throw new TypeError(`Tool ${name} needs a description.`);
    if (typeof execute !== "function") throw new TypeError(`Tool ${name} needs an execute function.`);
    if (tool.inputSchema !== undefined && (typeof tool.inputSchema !== "object" || tool.inputSchema === null)) throw new TypeError(`Tool ${name} has an invalid inputSchema.`);
    if (this.#tools.has(name)) throw domError(`A tool named ${name} is already registered.`, "InvalidStateError");
    const signal = options.signal;
    if (signal?.aborted) return;
    const annotationsGiven = !!tool.annotations && typeof tool.annotations === "object";
    const annotations = {};
    for (const key of ANNOTATION_KEYS) annotations[key] = annotationsGiven ? tool.annotations[key] === true : false;
    const entry = {
      name,
      title: typeof tool.title === "string" ? tool.title : "",
      description,
      inputSchema: tool.inputSchema ? structuredClone(tool.inputSchema) : null,
      outputSchema: tool.outputSchema ? structuredClone(tool.outputSchema) : null,
      annotations,
      // Not part of the native descriptor: tells the adapter whether the page chose the
      // hints or they are only defaults, so it can fail safe on unannotated tools.
      annotationsGiven,
      execute,
    };
    this.#tools.set(name, entry);
    signal?.addEventListener("abort", () => {
      if (this.#tools.get(name) === entry) {
        this.#tools.delete(name);
        this.#changed();
      }
    }, { once: true });
    this.#changed();
  }

  /** Legacy explainer API: unregister by name. */
  unregisterTool(name) {
    if (this.#tools.delete(name)) this.#changed();
  }

  /** Legacy explainer API: replace every tool at once. */
  provideContext({ tools = [] } = {}) {
    this.#tools.clear();
    return Promise.all(tools.map((tool) => this.registerTool(tool))).finally(() => this.#changed());
  }

  /** Legacy explainer API: remove every tool. */
  clearContext() {
    this.#tools.clear();
    this.#changed();
  }

  /**
   * List the registered tools, sorted by name, without their execute functions.
   */
  async getTools() {
    const origin = typeof location !== "undefined" ? location.origin : "";
    return [...this.#tools.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ execute, ...descriptor }) => ({ ...structuredClone(descriptor), origin }));
  }

  /**
   * Run a tool, by descriptor or by name.
   *
   * :return: What the tool's execute returned.
   */
  async executeTool(tool, input = {}, options = {}) {
    const name = typeof tool === "string" ? tool : tool?.name;
    const entry = this.#tools.get(name);
    if (!entry) throw domError(`No tool named ${name} is registered.`, "NotFoundError");
    if (typeof input === "string") input = JSON.parse(input);
    const signal = options.signal || new AbortController().signal;
    if (signal.aborted) throw domError("The tool call was aborted.", "AbortError");
    return entry.execute(structuredClone(input ?? {}), { signal });
  }

  /** Tell agents that tools are still being registered until the promise settles. */
  waitForToolsUntil(promise) {
    this.#waits.push(Promise.resolve(promise));
  }

  /** Resolves when every waitForToolsUntil promise settled, or after 10 seconds. */
  toolsReady(timeoutMs = 10000) {
    return readinessOf(this.#waits, timeoutMs);
  }

  #changed() {
    this.dispatchEvent(new Event("toolchange"));
  }
}

function readinessOf(waits, timeoutMs) {
  let timer;
  const settled = Promise.allSettled([...waits]);
  const cap = new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); });
  return Promise.race([settled, cap]).then(() => { clearTimeout(timer); });
}

/**
 * Install the polyfill when the browser has no WebMCP, and return the active context.
 * Also tracks waitForToolsUntil on a native context, which has no public way to ask
 * whether tools are ready.
 *
 * :param doc: The document (defaults to the global one).
 * :return: The native or polyfilled model context.
 */
export function installWebMCP(doc = globalThis.document) {
  if (!doc) throw new Error("WebMCP needs a document.");
  let context = doc.modelContext || globalThis.navigator?.modelContext;
  if (!context) {
    context = new ModelContextPolyfill();
    Object.defineProperty(doc, "modelContext", { value: context, configurable: true });
  } else if (!doc.modelContext) {
    Object.defineProperty(doc, "modelContext", { value: context, configurable: true });
  }
  if (globalThis.navigator && !globalThis.navigator.modelContext) {
    try {
      Object.defineProperty(globalThis.navigator, "modelContext", { value: context, configurable: true });
    } catch {
      // Some environments freeze navigator. The document property is the current API.
    }
  }
  if (!context.isPolyfill && !context.__agentifyWaits) {
    const waits = [];
    const original = context.waitForToolsUntil?.bind(context);
    Object.defineProperty(context, "__agentifyWaits", { value: waits });
    if (original) {
      context.waitForToolsUntil = (promise) => {
        waits.push(Promise.resolve(promise));
        return original(promise);
      };
    }
  }
  return context;
}

/**
 * Resolve when the page has finished registering tools: every waitForToolsUntil promise
 * settled, or 10 seconds passed, as WebMCP specifies.
 */
export function toolsReady(context, timeoutMs = 10000) {
  if (typeof context.toolsReady === "function") return context.toolsReady(timeoutMs);
  return readinessOf(context.__agentifyWaits || [], timeoutMs);
}
