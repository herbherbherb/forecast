import { EventEmitter } from 'node:events';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const terminal = (status) => ['completed', 'failed', 'cancelled', 'interrupted'].includes(status);

export class RunStore {
  constructor(dataDir) {
    this.directory = join(dataDir, 'runs');
    this.runs = new Map();
    this.events = new EventEmitter();
    this.events.setMaxListeners(0);
    this.pending = Promise.resolve();
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    for (const file of await readdir(this.directory)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(file)) continue;
      let run;
      try { run = JSON.parse(await readFile(join(this.directory, file), 'utf8')); }
      catch { continue; }
      if (file !== `${run?.id}.json` || !Array.isArray(run.questions)) continue;
      if (!terminal(run.status)) {
        run.status = 'interrupted';
        run.phase = 'interrupted';
        run.error = 'The server restarted during research. Saved findings remain available; start a new run to continue.';
        run.updatedAt = new Date().toISOString();
        run.sequence += 1;
        for (const question of run.questions) if (question.status !== 'completed') question.status = 'skipped';
        await this.save(run);
      }
      this.runs.set(run.id, run);
    }
  }

  async save(run) {
    const file = join(this.directory, `${run.id}.json`);
    await writeFile(`${file}.tmp`, JSON.stringify(run), { mode: 0o600 });
    await rename(`${file}.tmp`, file);
  }

  async create(brief, mode) {
    const now = new Date().toISOString();
    const run = {
      id: randomUUID(), mode, status: 'queued', phase: 'briefing', ...brief,
      questions: brief.questions.map((question) => ({ ...question, status: 'queued', summary: '', claims: [] })),
      createdAt: now, updatedAt: now, sequence: 0, activity: [],
      assessment: null, sources: [], scenario: null, error: '',
    };
    await this.save(run);
    this.runs.set(run.id, run);
    return structuredClone(run);
  }

  get(id) { return this.runs.has(id) ? structuredClone(this.runs.get(id)) : null; }

  list() {
    return [...this.runs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20)
      .map(({ id, mode, status, event, outcome, createdAt, updatedAt }) => ({ id, mode, status, event, outcome, createdAt, updatedAt }));
  }

  update(id, mutate) {
    const operation = this.pending.then(async () => {
      const run = this.get(id);
      if (!run) throw new Error('Run not found.');
      mutate(run);
      run.sequence += 1;
      run.updatedAt = new Date().toISOString();
      try { await this.save(run); }
      catch (error) {
        // A failed durable write must still terminate the visible run and unblock subscribers.
        run.status = 'failed';
        run.phase = 'failed';
        run.error = 'Research stopped because the workspace could not save updates. The latest findings may not be saved. Restore disk space or workspace access, then start a new run.';
        for (const question of run.questions) if (question.status !== 'completed') question.status = 'skipped';
        this.runs.set(id, run);
        this.events.emit(id, structuredClone(run));
        throw error;
      }
      this.runs.set(id, run);
      this.events.emit(id, structuredClone(run));
      return structuredClone(run);
    });
    this.pending = operation.catch(() => {});
    return operation;
  }
}
