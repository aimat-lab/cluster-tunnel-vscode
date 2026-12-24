import Module = require("module");

// VS Code provides the `vscode` module only to a running extension. Import this file
// before one that imports `vscode`, and it gets the few parts below in its place.

type Listener<T> = (event: T) => void;

class EventEmitter<T> {
  private readonly listeners = new Set<Listener<T>>();

  readonly event = (listener: Listener<T>) => {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  };

  fire(event: T): void {
    this.listeners.forEach((listener) => listener(event));
  }

  dispose(): void {
    this.listeners.clear();
  }
}

type Load = (request: string, ...rest: unknown[]) => unknown;
const loader = Module as unknown as { _load: Load };
const loadModule = loader._load;
loader._load = (request, ...rest) => (request === "vscode" ? { EventEmitter } : loadModule(request, ...rest));
