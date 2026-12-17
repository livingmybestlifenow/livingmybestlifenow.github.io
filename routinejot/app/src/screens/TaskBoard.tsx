import { useState } from 'react'
import { formatShortDate } from '../format'
import { dayTasks, masterTasks, priorityCode } from '../logic'
import { useStore } from '../store'
import { PRIORITIES, STATUS_LABEL, STATUS_MARK, type Priority, type Task, type TaskStatus } from '../types'
import { Button, message } from '../ui'

const STATUSES: TaskStatus[] = ['open', 'progress', 'done', 'delegated', 'deleted']

export function TaskBoard({ date }: { date: string | null }) {
  const store = useStore()
  const tasks = date == null ? masterTasks(store.tasks) : dayTasks(store.tasks, date)
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>('A')
  const [error, setError] = useState<string | null>(null)

  async function add() {
    const next = title.trim()
    if (!next) return
    setError(null)
    try {
      await store.addTask(next, priority, date)
      setTitle((current) => (current.trim() === next ? '' : current))
    } catch (caught) {
      setError(message(caught))
    }
  }

  return (
    <div className="grid gap-3">
      <div className="grid gap-2">
        <input
          data-testid={date == null ? 'master-title' : 'task-title'}
          className="field"
          placeholder={date == null ? 'An undated task' : 'A task for this day'}
          aria-label={date == null ? 'Master task' : 'Task for this day'}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
          <select
            data-testid={date == null ? 'master-priority' : 'task-priority'}
            className="field"
            aria-label="Priority"
            value={priority}
            onChange={(event) => setPriority(event.target.value as Priority)}
          >
            {PRIORITIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <Button data-testid={date == null ? 'master-add' : 'task-add'} onClick={() => void add()}>
            Add task
          </Button>
        </div>
      </div>
      {tasks.length === 0 ? <p className="text-sm leading-relaxed text-mist">{date == null ? 'Nothing is waiting on the master list.' : 'No tasks on this page yet.'}</p> : null}
      <ul className="grid gap-3">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} />
        ))}
      </ul>
      <p className="text-sm leading-relaxed text-mist">A is the must, B is should, C is could. Marks: done, in progress, forwarded, delegated, deleted.</p>
      {error ? (
        <p role="alert" className="text-bad">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function TaskRow({ task }: { task: Task }) {
  const store = useStore()
  const [forwarding, setForwarding] = useState(false)
  const [when, setWhen] = useState(task.date ?? '')
  const [delegate, setDelegate] = useState(task.delegate)
  const [error, setError] = useState<string | null>(null)
  const code = priorityCode(task.priority, task.rank)
  const struck = task.status === 'done' || task.status === 'deleted'

  async function run(work: () => Promise<void>) {
    setError(null)
    try {
      await work()
    } catch (caught) {
      setError(message(caught))
    }
  }

  return (
    <li className="page grid gap-3 p-4">
      <div className="flex items-start gap-3">
        <span className="mono pt-1 text-lg font-semibold text-accenttext" data-testid="task-code">
          {code}
        </span>
        <p className={struck ? 'min-h-12 flex-1 pt-1 text-lg line-through decoration-2 opacity-70' : 'min-h-12 flex-1 pt-1 text-lg'}>
          <span className="sr-only">{STATUS_MARK[task.status]} </span>
          <span>{task.title}</span>
        </p>
      </div>
      {task.forwardedFrom ? <p className="text-sm text-mist">Forwarded from {formatShortDate(task.forwardedFrom)}</p> : null}
      <label className="grid gap-2">
        <span className="text-sm font-semibold text-mist">
          {STATUS_MARK[task.status]} Status
        </span>
        <select
          className="field"
          aria-label={`Status for ${task.title}`}
          value={task.status}
          onChange={(event) => {
            void run(() => store.setTaskStatus(task.id, event.target.value as TaskStatus))
          }}
        >
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_MARK[status]} {STATUS_LABEL[status]}
            </option>
          ))}
        </select>
      </label>
      {task.status === 'delegated' ? (
        <label className="grid gap-2">
          <span className="text-sm font-semibold text-mist">Delegated to</span>
          <input
            className="field"
            aria-label={`Delegated to for ${task.title}`}
            value={delegate}
            onChange={(event) => setDelegate(event.target.value)}
            onBlur={() => {
              void run(() => store.setTaskDelegate(task.id, delegate))
            }}
          />
        </label>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        {PRIORITIES.map((priority) => (
          <button
            key={priority}
            type="button"
            aria-pressed={task.priority === priority}
            aria-label={`Set ${task.title} to ${priority}`}
            className={
              task.priority === priority
                ? 'min-h-12 rounded-2xl fill-accent font-semibold'
                : 'min-h-12 rounded-2xl border border-line bg-panel2 font-semibold text-cream'
            }
            onClick={() => {
              void run(() => store.setTaskPriority(task.id, priority))
            }}
          >
            {priority}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" aria-label={`Move ${task.title} up`} onClick={() => void run(() => store.moveTaskRank(task.id, -1))}>
          Up
        </Button>
        <Button variant="secondary" aria-label={`Move ${task.title} down`} onClick={() => void run(() => store.moveTaskRank(task.id, 1))}>
          Down
        </Button>
      </div>
      {forwarding ? (
        <div className="grid gap-2">
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-mist">{task.date ? 'Forward to' : 'Put on a day'}</span>
            <input data-testid="forward-date" className="field" type="date" value={when} onChange={(event) => setWhen(event.target.value)} />
          </label>
          <Button
            data-testid="forward-confirm"
            disabled={!when || when === task.date}
            onClick={() => {
              void run(async () => {
                await store.moveTask(task.id, when)
                setForwarding(false)
              })
            }}
          >
            {task.date ? 'Move task' : 'Put on this day'}
          </Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          aria-label={`${task.date ? 'Forward' : 'Schedule'} ${task.title}`}
          onClick={() => setForwarding(true)}
        >
          {task.date ? 'Forward' : 'Schedule'}
        </Button>
      )}
      {error ? (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      ) : null}
    </li>
  )
}
