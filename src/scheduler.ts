// A subscriber may share just part of a batch. The model call belongs to the
// union of live subscribers, not to the first DOM node that requested it.
export type Ticket = { priority: number; signal: AbortSignal }
type Emit = (index: number, text: string, draft?: boolean) => void
type Execute = (indices: number[], signal: AbortSignal, preview: Emit) => Promise<(string | undefined)[]>
type Task = {
  keys: string[]
  listeners: Map<Ticket, Emit>
  previews: Map<number, string>
  controller: AbortController
  promise: Promise<(string | undefined)[]>
  start: () => void
  reject: (e: unknown) => void
}
export class Scheduler {
  private flights = new Map<string, Task>()
  private waiting = new Set<Task>()
  private slots: number
  constructor(slots = 3) {
    this.slots = slots
  }
  private forget(task: Task) {
    for (const k of task.keys) if (this.flights.get(k) === task) this.flights.delete(k)
    this.waiting.delete(task)
  }
  private pump() {
    while (this.slots > 0 && this.waiting.size) {
      let next: Task | undefined
      let best = Infinity
      for (const task of this.waiting) {
        for (const [ticket] of task.listeners) {
          if (ticket.priority < best && !ticket.signal.aborted) {
            next = task
            best = ticket.priority
          }
        }
        if (best === 0) break
      }
      if (!next) return
      this.slots--
      this.waiting.delete(next)
      next.start()
    }
  }
  private create(keys: string[], indices: number[], execute: Execute) {
    const controller = new AbortController()
    let resolve!: (values: (string | undefined)[]) => void
    let reject!: (e: unknown) => void
    const promise = new Promise<(string | undefined)[]>((ok, fail) => {
      resolve = ok
      reject = fail
    })
    const task: Task = {
      keys,
      controller,
      promise,
      reject,
      listeners: new Map(),
      previews: new Map(),
      start: () => {
        const preview: Emit = (i, text, draft) => {
          if (controller.signal.aborted) return
          if (!draft) task.previews.set(i, text)
          for (const emit of task.listeners.values()) emit(i, text, draft)
        }
        void Promise.resolve()
          .then(() => {
            controller.signal.throwIfAborted()
            return execute(indices, controller.signal, preview)
          })
          .then(resolve, reject)
          .finally(() => {
            this.forget(task)
            task.listeners.clear()
            this.slots++
            this.pump()
          })
      },
    }
    for (const k of keys) this.flights.set(k, task)
    this.waiting.add(task)
    return task
  }
  async run(ticket: Ticket, keys: string[], execute: Execute, preview: Emit) {
    ticket.signal.throwIfAborted()
    const fresh: number[] = []
    const groups = new Set<Task>()
    for (const [i, k] of keys.entries()) {
      const old = this.flights.get(k)
      if (old) groups.add(old)
      else fresh.push(i)
    }
    if (fresh.length)
      groups.add(
        this.create(
          fresh.map((i) => keys[i]),
          fresh,
          execute,
        ),
      )
    const values: (string | undefined)[] = Array(keys.length)
    const detach = () => {
      for (const task of groups) {
        if (!task.listeners.delete(ticket) || task.listeners.size) continue
        if (ticket.signal.aborted) {
          const queued = this.waiting.has(task)
          this.forget(task)
          task.controller.abort()
          if (queued) task.reject(ticket.signal.reason)
        }
      }
    }
    ticket.signal.addEventListener('abort', detach, { once: true })
    const jobs = Array.from(groups, async (task) => {
      const map = task.keys.map((k) => keys.indexOf(k))
      const emit: Emit = (j, text, draft) => {
        if (map[j] >= 0) preview(map[j], text, draft)
      }
      task.listeners.set(ticket, emit)
      for (const [j, text] of task.previews) emit(j, text)
      const result = await task.promise
      for (const [j, i] of map.entries()) if (i >= 0) values[i] = result[j]
    })
    this.pump()
    try {
      const settled = await Promise.allSettled(jobs)
      ticket.signal.throwIfAborted()
      const error = settled.find((r) => r.status === 'rejected')
      return { values, shared: keys.length - fresh.length, error: error?.reason }
    } finally {
      ticket.signal.removeEventListener('abort', detach)
      detach()
    }
  }
}
