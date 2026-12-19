export class ProjectListeners {
    readonly #set = new Set<() => void>();
    #depth = 0;
    #pending = false;
    #bulkDepth = 0;
    #solveDue = false;

    add(fn: () => void): void {
        this.#set.add(fn);
    }

    delete(fn: () => void): void {
        this.#set.delete(fn);
    }

    batch<T>(fn: () => T): T {
        this.#depth++;
        try {
            return fn();
        } finally {
            this.#depth--;
            if (this.#depth === 0 && this.#pending) {
                this.#pending = false;
                this.notify();
            }
        }
    }

    /** `fn` as one bulk update: one notification, and `solve` run once at the end of the outermost
     *  one if a write inside asked for it. */
    bulk<T>(fn: () => T, solve: () => void): T {
        return this.batch(() => {
            this.#bulkDepth++;
            try {
                return fn();
            } finally {
                this.#bulkDepth--;
                if (this.#bulkDepth === 0 && this.#solveDue) {
                    this.#solveDue = false;
                    solve();
                }
            }
        });
    }

    /** Run `solve` now, or mark it due at the end of the bulk update under way. */
    solveNowOrAfterBulk(solve: () => void): void {
        if (this.#bulkDepth > 0) this.#solveDue = true;
        else solve();
    }

    notify(): void {
        if (this.#depth > 0) {
            this.#pending = true;
            return;
        }
        this.#set.forEach((fn) => fn());
    }
}
