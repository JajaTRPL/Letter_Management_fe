/**
 * Vitest setup: make sure `localStorage` / `sessionStorage` are real Storage
 * objects in every test.
 *
 * Node 22+ ships its own Web Storage globals; without `--localstorage-file`
 * they resolve to `undefined` and shadow the jsdom ones, so any test touching
 * storage crashed in its setup ("Cannot read properties of undefined"). This
 * only runs under Vitest and is never part of the production bundle.
 */
type StorageKey = 'localStorage' | 'sessionStorage';

class MemoryStorage implements Storage {
    private store = new Map<string, string>();

    get length(): number {
        return this.store.size;
    }

    clear(): void {
        this.store.clear();
    }

    getItem(key: string): string | null {
        return this.store.has(String(key)) ? this.store.get(String(key))! : null;
    }

    key(index: number): string | null {
        return Array.from(this.store.keys())[index] ?? null;
    }

    removeItem(key: string): void {
        this.store.delete(String(key));
    }

    setItem(key: string, value: string): void {
        this.store.set(String(key), String(value));
    }
}

const readStorage = (target: object, key: StorageKey): Storage | undefined => {
    try {
        const value = (target as Record<StorageKey, Storage | undefined>)[key];
        return value && typeof value.getItem === 'function' ? value : undefined;
    } catch {
        return undefined;
    }
};

const jsdomWindow = (globalThis as { jsdom?: { window?: object } }).jsdom?.window;

for (const key of ['localStorage', 'sessionStorage'] as const) {
    if (readStorage(globalThis, key)) continue;

    const storage = (jsdomWindow && readStorage(jsdomWindow, key)) ?? new MemoryStorage();
    Object.defineProperty(globalThis, key, {
        configurable: true,
        enumerable: true,
        get: () => storage,
    });
}
