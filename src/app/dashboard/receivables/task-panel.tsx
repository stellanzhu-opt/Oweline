import type { receivableTasks } from "@/db/schema";
import { CaseForm } from "./case-form";

type Task = typeof receivableTasks.$inferSelect;

export function taskTitle(row: Task, zh: boolean) {
  return row.title || (row.taskType === "broken_promise_followup"
    ? zh ? "跟进未履行的付款承诺" : "Follow up on unkept promise"
    : zh ? "跟进付款承诺" : "Follow up on payment promise");
}

export function TaskPanel({ rows, invoiceId, canEdit, zh, zone }: {
  rows: Task[]; invoiceId: string; canEdit: boolean; zh: boolean; zone: string;
}) {
  const t = (en: string, cn: string) => zh ? cn : en;
  const display = new Intl.DateTimeFormat(zh ? "zh-CN" : "en", { timeZone: zone, dateStyle: "medium", timeStyle: "short" });
  return <section aria-label={t("Follow-up tasks", "跟进任务")} className="space-y-3 rounded border p-3">
    <h3 className="font-semibold">{t("Follow-up tasks", "跟进任务")}</h3>
    {canEdit && <details>
      <summary>{t("Create follow-up task", "创建跟进任务")}</summary>
      <CaseForm task invoiceId={invoiceId} change="create" label={t("Create task", "创建任务")} zh={zh}>
        <label>{t("Task title", "任务标题")} <input name="title" required maxLength={150} className="rounded border px-2" /></label>
        <label>{t("Task description", "任务说明")} <textarea name="description" maxLength={1000} className="rounded border px-2" /></label>
        <label>{t("Due date and time", "到期时间")} · {zone} <input name="date" type="datetime-local" required /></label>
        <label>{t("Priority", "优先级")} <select name="priority"><option value="0">{t("Normal", "普通")}</option><option value="1">{t("High", "高")}</option><option value="2">{t("Urgent", "紧急")}</option></select></label>
      </CaseForm>
    </details>}
    {rows.map((row) => {
      const actions = { task: true, invoiceId, caseId: row.id, version: row.version, zh };
      return <article key={row.id} className="space-y-2 rounded border p-3" aria-label={taskTitle(row, zh)}>
        <p className="font-medium">{taskTitle(row, zh)}</p>
        {row.description && <p>{row.description}</p>}
        <p className="text-sm">{row.status} · {row.assignedTo ? t("Assigned to you", "由你负责") : t("Unassigned", "未分配")} · {display.format(row.snoozedUntil ?? row.dueAt)}</p>
        {canEdit && ["open", "in_progress", "snoozed"].includes(row.status) && <div className="flex flex-wrap gap-2">
          <CaseForm {...actions} change={row.assignedTo ? "unassign" : "claim"} label={row.assignedTo ? t("Unassign task", "取消分配") : t("Claim task", "认领任务")} />
          {row.status === "open" && <CaseForm {...actions} change="start" label={t("Start task", "开始任务")} />}
          <CaseForm {...actions} change="complete" label={t("Complete task", "完成任务")} />
          <CaseForm {...actions} change="cancel" label={t("Cancel task", "取消任务")} />
          {row.status === "snoozed" ? <CaseForm {...actions} change="resume" label={t("Resume task", "恢复任务")} /> : <details>
            <summary>{t("Delay task", "延后任务")}</summary>
            <CaseForm {...actions} change="snooze" label={t("Confirm delay", "确认延后")}>
              <label>{t("Delay until", "延后至")} · {zone} <input name="date" type="datetime-local" required /></label>
            </CaseForm>
          </details>}
        </div>}
      </article>;
    })}
  </section>;
}
