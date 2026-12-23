export type Priority = 1 | 2 | 3;

export type Task = {
  id: number;
  title: string;
  /** Local wall-clock time, "HH:MM" (24h). */
  start_time: string;
  duration_min: number;
  /** Weekday digits as in Date.getDay(): "0123456" is every day, "12345" is Mon-Fri. */
  days: string;
  remind_before_min: number;
  /** 1 = high, 2 = normal, 3 = low. */
  priority: Priority;
};

export type TaskInput = Omit<Task, 'id'>;

/** `missed` is set by the call engine once every ring went unanswered. */
export type LogStatus = 'pending' | 'done' | 'skipped' | 'snoozed' | 'missed';

export type Log = {
  id: number;
  task_id: number;
  /** Local date, "YYYY-MM-DD". */
  date: string;
  status: LogStatus;
  note: string | null;
  updated_at: number;
};

export type LogWithTask = Log & Omit<Task, 'id'>;

/** Ring state of one task on one day. */
export type CallState = {
  task_id: number;
  date: string;
  /** -1 = first ring still to come, 0 = first ring, 1..MAX_RERINGS = re-rings. */
  attempt: number;
  state: 'open' | 'accepted' | 'missed' | 'closed';
  last_ring_at: number;
  next_ring_at: number | null;
};

/** One ring of the phone. */
export type Ring = {
  taskId: number;
  date: string;
  attempt: number;
  ringAt: number;
};
