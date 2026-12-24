import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import { useToast } from "../../hooks/useToast";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Bell,
  CheckCircle,
  CircleAlert,
  ClipboardList,
  Clock,
  RotateCcw,
  X,
} from "lucide-react";
import { CASE_NOTES_LABELS, CASE_VIEW_LABELS, FEEDBACK_LABELS, NOTICE_LABELS } from "../../constants/labels";
import { taskNotificationsKey, useTaskNotifications } from "../../hooks/api/useTasksApi";
import { caseTaskPhotoUrl } from "../../hooks/api/useProfilePhoto";
import { useDropdown } from "../../hooks/useDropdown";
import { formatCaseCount, formatRecentDateTime, formatTaskNumber } from "../../utils/formatters";
import { getCaseListLink } from "../../utils/userSections";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import ShortUserName from "../common/ShortUserName";
import api from "../../api/api";

function NoticeRow({ item, userId, showDirection, today, fresh, onClose, onDismiss, popup = false, popupRef, popupOpen = true }) {
  const isCase = item.kind === "overdue_case";
  const isReminder = item.kind === "reminder";
  const isCopyAssignment = item.kind === "assigned_copy";
  const isCopyOverdue = item.kind === "overdue_task_copy";
  const isAssignment = item.kind === "assigned" || isCopyAssignment;
  const isMultiCaseAssignment = isAssignment && item.case_count > 1;
  const isOverdueTask = item.kind === "overdue_task" || isCopyOverdue;
  const isSubmit = item.kind === "submit";
  const isTerminated = item.kind === "terminate";
  const isReturn = item.kind === "return";
  const isAccepted = item.kind === "accept";
  const Icon = isTerminated ? Ban : isCase
    ? Clock
    : isReminder
      ? Bell
      : isOverdueTask
        ? CircleAlert
        : isReturn
          ? RotateCcw
          : isAccepted
            ? CheckCircle
            : ClipboardList;
  const iconColor =
    isCase || isOverdueTask || isTerminated
      ? "text-red-600"
      : isReturn
        ? "text-orange-600"
        : isAccepted
          ? "text-green-700"
          : "text-blue-600";
  const title = isCase ? "Случаи" : isReminder ? CASE_NOTES_LABELS.reminder : CASE_NOTES_LABELS.task;
  const caseDestination = getCaseListLink({
    direction: item.direction, caseId: item.case_id, number: item.number,
  });
  const number = formatTaskNumber(item.task_number, item.direction);
  const taskTab =
    isCopyAssignment || isCopyOverdue
      ? "copy"
      : isReminder
        ? "reminder"
        : item.kind === "submit"
          ? "authored"
          : item.kind === "accept"
            ? "completed"
            : "assigned";
  const destination = isCase
    ? caseDestination
    : {
        to: "/tasks",
        state: {
          returnTo: caseDestination.to,
          taskNoticeTarget: isMultiCaseAssignment
            ? { taskNumber: number, tab: "all" }
            : { requestId: item.request_id, tab: taskTab },
        },
      };
  const eventText = {
    submit: "подготовил ответ к",
    return: "вернул",
    terminate: "прекратил",
    assigned: "поручил Вам",
    assigned_copy: "поручил сотруднику",
    overdue_task_copy: item.assignee
      ? "нарушен срок исполнения"
      : "Нарушен срок исполнения",
    overdue_task: "Нарушен срок исполнения",
  }[item.kind];
  const linkedHeading = isReminder;
  const Heading = linkedHeading ? Link : "div";
  const linkClass =
    "relative z-10 align-baseline text-blue-700 underline-offset-2 hover:underline focus-visible:underline";
  const needsDative =
    isAssignment || isOverdueTask || isReturn || isSubmit || isAccepted || isTerminated;
  const caseLink = (
    <Link
      {...caseDestination}
      onClick={onClose}
      className={linkClass}
    >
      {needsDative ? "Случаю" : eventText ? "Случая" : "Случай"}{" "}
      <span className="whitespace-nowrap">№{item.number}</span>
    </Link>
  );

  const person = (name, id) => (
    <ShortUserName
      name={name}
      userId={id}
      photoUrl={caseTaskPhotoUrl(item.case_id, id, userId)}
      className="relative inline! pl-5 font-semibold [&>span:first-child]:absolute [&>span:first-child]:top-1/2 [&>span:first-child]:left-0 [&>span:first-child]:-translate-y-1/2"
    />
  );

  return (
    <li
      ref={popupRef}
      data-open={popup ? popupOpen : undefined}
      inert={popup && !popupOpen}
      tabIndex={-1}
      className={`relative px-4 py-3 ${popup ? "dropdown-reveal pointer-events-auto rounded-xl border border-blue-100 bg-white/60 backdrop-blur-sm hover:bg-white" : "hover:bg-slate-50"} ${fresh ? "font-bold" : ""}`}
    >
      <div className="min-w-0 pr-10 text-sm text-slate-900">
        {popup && <p className="mb-1.5 font-bold text-slate-900">{NOTICE_LABELS.newNotification}</p>}
        <Heading
          {...(linkedHeading ? { ...destination, onClick: onClose } : {})}
          className={`inline-flex max-w-full flex-wrap items-baseline gap-x-2 gap-y-1 ${linkedHeading ? "after:absolute after:inset-0" : ""}`}
        >
          <Icon
            size={17}
            className={`shrink-0 ${iconColor} self-center`}
            aria-hidden="true"
          />
          <span className={fresh ? "font-bold" : "font-semibold"}>{title}</span>
          <span className="text-xs text-slate-600">
            {formatRecentDateTime(item.created_at, today)}
          </span>
          {fresh && (
            <span
              className="size-2 self-center rounded-full bg-red-600"
              aria-label="Новое"
            />
          )}
        </Heading>
        {isCase ? (
          <p className="mt-1 text-left">
            {caseLink} {item.case_status?.toLocaleLowerCase("ru")}{" "}
            {item.overdue_days} {dayWord(item.overdue_days)} и более.
          </p>
        ) : (
          <>
            <div className="mt-1 text-left">
              {item.actor_name && !isAccepted && (
                <>{person(item.actor_name, item.actor_id)} </>
              )}
              {isCopyOverdue && item.assignee && (
                <>
                  У сотрудника{" "}
                  {person(item.assignee.name, item.assignee.id)}{" "}
                </>
              )}
              {(eventText || isAccepted) && (
                <>
                  {eventText}
                  {isCopyAssignment && item.assignee && (
                    <> {person(item.assignee.name, item.assignee.id)}</>
                  )}
                  {isAssignment &&
                    !isMultiCaseAssignment &&
                    item.other_recipients > 0 &&
                    ` и ещё ${item.other_recipients} ${new Intl.PluralRules("ru").select(item.other_recipients) === "one" ? "сотруднику" : "сотрудникам"}`}
                  {eventText && " "}
                  <Link
                    {...destination}
                    onClick={onClose}
                    className={linkClass}
                  >
                    {isAccepted
                      ? CASE_NOTES_LABELS.task
                      : isSubmit
                        ? "Задаче"
                        : isOverdueTask
                          ? CASE_VIEW_LABELS.notes
                          : isMultiCaseAssignment && !isCopyAssignment
                            ? "задачу"
                            : "Задачу"}
                    {number && (
                      <>
                        {" "}
                        <span className="whitespace-nowrap">№{number}</span>
                      </>
                    )}
                  </Link>
                  {needsDative ? " по " : " у "}
                </>
              )}
              {isMultiCaseAssignment ? formatCaseCount(item.case_count, "dative") : caseLink}
              {isReturn && " на доработку"}
              {isAccepted && " исполнена и принята"}
              {isAccepted || !item.detail?.trim() ? "." : ":"}
            </div>
            {item.detail?.trim() && (
              <div className="mt-2 rounded-r-md border-l-2 border-slate-300 bg-slate-100 px-2.5 py-1.5">
                <p className="line-clamp-2 wrap-anywhere whitespace-pre-wrap">
                  {item.detail}
                </p>
              </div>
            )}
            {isCopyAssignment && (
              <p className="mt-1 text-slate-600">Вы включены в копию</p>
            )}
          </>
        )}
        {showDirection && (
          <p className="mt-1 text-xs text-slate-600">
            {item.direction === "train" ? "Электропоезда" : "Локомотивы"}
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label={popup ? NOTICE_LABELS.close : "Удалить уведомление"}
        onClick={() => onDismiss(item.id)}
        className={`absolute top-3 right-4 z-10 rounded p-1 text-slate-500 ${popup ? "hover:bg-slate-100 hover:text-slate-900" : "hover:bg-red-50 hover:text-red-600"}`}
      >
        <X size={21} aria-hidden="true" />
      </button>
    </li>
  );
}

function dayWord(days) {
  return (
    { one: "день", few: "дня", many: "дней" }[
      new Intl.PluralRules("ru").select(days)
    ] ?? "дней"
  );
}

const UNREAD_FEED_THRESHOLD = 5;
const EMPTY_ITEMS = [];

function visibleItems(data, expanded) {
  const pages = expanded ? data?.pages : data?.pages.slice(0, 1);
  return Array.from(new Map(
    (pages ?? []).flatMap(({ items }) => items.map((item) => [item.id, item])),
  ).values());
}

async function refreshInbox(client, userId) {
  const filters = { queryKey: taskNotificationsKey(userId) };
  const options = { cancelRefetch: false };
  // Дожидаемся загрузки старой страницы и только потом обновляем счётчик.
  if (client.isFetching(filters)) await client.invalidateQueries(filters, options);
  await client.invalidateQueries(filters, options);
}

function TimedNotice({ item, onHide, ...props }) {
  const { id } = item;
  const popupRef = useRef(null);
  const [open, setOpen] = useState(true);
  const present = useAnimatedPresence(open);
  useEffect(() => {
    if (!present) onHide(id);
  }, [id, onHide, present]);

  useEffect(() => {
    if (!open) return;
    const popup = popupRef.current;
    let hovered = popup.matches(":hover");
    let remaining = 5000;
    let startedAt;
    let timer;
    function updateTimer() {
      if (hovered || document.hidden || !document.hasFocus()) {
        if (timer !== undefined) {
          window.clearTimeout(timer);
          timer = undefined;
          remaining = Math.max(0, remaining - (performance.now() - startedAt));
        }
      } else if (timer === undefined) {
        startedAt = performance.now();
        timer = window.setTimeout(() => setOpen(false), remaining);
      }
    }

    function pauseOnHover() {
      hovered = true;
      updateTimer();
      remaining = 5000;
    }
    function resumeAfterHover() {
      hovered = false;
      updateTimer();
    }

    popup.addEventListener("mouseenter", pauseOnHover);
    popup.addEventListener("mouseleave", resumeAfterHover);
    updateTimer();
    document.addEventListener("visibilitychange", updateTimer);
    window.addEventListener("focus", updateTimer);
    window.addEventListener("blur", updateTimer);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", updateTimer);
      window.removeEventListener("focus", updateTimer);
      window.removeEventListener("blur", updateTimer);
      popup.removeEventListener("mouseenter", pauseOnHover);
      popup.removeEventListener("mouseleave", resumeAfterHover);
    };
  }, [open]);

  if (!present) return null;
  const close = () => setOpen(false);
  return (
    <NoticeRow {...props} item={item} popup popupRef={popupRef} popupOpen={open}
      onDismiss={close} onClose={close} />
  );
}

function NoticePopups({ userId, showDirection, today, latestId, updatedAt, anchorRef }) {
  const { toastOutlet } = useToast();
  const cursor = useRef(null);
  const [popups, setPopups] = useState([]);
  const [top, setTop] = useState(0);
  useEffect(() => {
    const header = anchorRef.current?.closest("header");
    if (!header) return;
    const measure = () => setTop(Math.ceil(header.getBoundingClientRect().height) + 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [anchorRef]);
  const hide = useCallback((id) => {
    setPopups((items) => items.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    if (latestId == null) return;
    if (cursor.current == null) {
      cursor.current = latestId;
      return;
    }
    const afterId = cursor.current;
    if (latestId <= afterId) return;

    const controller = new AbortController();
    api.get("/users/me/notifications", {
      params: { after_id: afterId },
      signal: controller.signal,
    }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const newest = data.items.reduce((max, item) => Math.max(max, item.id), latestId);
      cursor.current = newest;
      setPopups((previous) => [...previous, ...data.items.toReversed()]);
    }).catch(() => {
      // Повторяем при следующем обновлении колокольчика, сохраняя курсор.
    });
    return () => controller.abort();
  }, [latestId, updatedAt]);

  if (!toastOutlet || !popups.length) return null;
  return createPortal(
    <ul aria-label={NOTICE_LABELS.newNotification} aria-live="polite"
      style={{ top, maxHeight: `calc(100dvh - ${top}px + 1rem)` }}
      className="fixed right-10 -m-4 flex w-[calc(min(24rem,100vw-3rem)+2rem)] flex-col gap-2 self-end overflow-y-auto p-4">
      {popups.map((item) => (
        <TimedNotice key={item.id} {...{ item, userId, showDirection, today }} onHide={hide} />
      ))}
    </ul>,
    toastOutlet,
  );
}

export default function NotificationsMenu({ userId, showDirection }) {
  const { isOpen, containerRef, toggleDropdown, closeDropdown } = useDropdown();
  const query = useTaskNotifications(userId);
  const today = useBusinessDate();
  const { data, isPending, isError, isFetching, isFetchingNextPage, isFetchNextPageError } = query;
  const panelId = useId();
  const listRef = useRef(null);
  const focusAfterId = useRef(null);
  const readAttempts = useRef(new Set());
  const [fresh, setFresh] = useState([]);
  const [unreadFeed, setUnreadFeed] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [actionError, setActionError] = useState(false);
  const client = useQueryClient();
  const unread = data?.pages[0]?.unread ?? 0;
  const recentItems = useMemo(() => visibleItems(data, expanded), [data, expanded]);
  const items = unreadFeed ? unreadFeed.items ?? EMPTY_ITEMS : recentItems;
  const hiddenPage = !expanded && data?.pages.length > 1;
  const hasOlder = hiddenPage || query.hasNextPage;

  useEffect(() => {
    if (!isOpen && data?.pages.length > 1) {
      client.setQueryData(taskNotificationsKey(userId), (current) => current && ({
        pages: current.pages.slice(0, 1),
        pageParams: current.pageParams.slice(0, 1),
      }));
    }
  }, [client, data, isOpen, userId]);

  useEffect(() => {
    if (!isOpen || focusAfterId.current === null) return;
    const index = items.findIndex(({ id }) => id === focusAfterId.current) + 1;
    if (!index || !listRef.current?.children[index]) return;
    listRef.current.children[index].focus();
    focusAfterId.current = null;
  }, [isOpen, items]);

  useEffect(() => {
    if (!isOpen) return;
    const markVisibleRead = () => {
      if (document.hidden) return;
      const attempted = readAttempts.current;
      const ids = items
        .filter(({ id, read_at }) => !read_at && !attempted.has(id))
        .map(({ id }) => id);
      if (!ids.length) return;
      ids.forEach((id) => attempted.add(id));

      // Отмечаем прочитанными только показанные строки, по пять за запрос.
      const batches = [];
      for (let i = 0; i < ids.length; i += 5) batches.push(ids.slice(i, i + 5));
      void Promise.allSettled(batches.map((batch) => {
        const params = new URLSearchParams(batch.map((id) => ["ids", String(id)]));
        return api.post("/users/me/notifications/read", null, { params });
      })).then(async (results) => {
        const readIds = batches.flatMap((batch, index) =>
          results[index].status === "fulfilled" ? batch : [],
        );
        if (readAttempts.current === attempted) {
          setFresh((previous) => [...previous, ...readIds]);
          if (readIds.length !== ids.length) setActionError(true);
        }
        if (readIds.length) await refreshInbox(client, userId);
      });
    };
    markVisibleRead();
    document.addEventListener("visibilitychange", markVisibleRead);
    return () => document.removeEventListener("visibilitychange", markVisibleRead);
  }, [client, isOpen, items, userId]);

  async function loadUnread(attempt) {
    setUnreadFeed({ loading: true });
    try {
      const { data: feed } = await api.get("/users/me/notifications", {
        params: { unread_only: true },
      });
      if (readAttempts.current === attempt) setUnreadFeed({ items: feed.items });
    } catch {
      if (readAttempts.current === attempt) setUnreadFeed({ error: true });
    }
  }

  function toggle() {
    if (!isOpen) {
      readAttempts.current = new Set();
      focusAfterId.current = null;
      setExpanded(false);
      setActionError(false);
      setFresh([]);
      if (unread >= UNREAD_FEED_THRESHOLD) void loadUnread(readAttempts.current);
      else setUnreadFeed(null);
    }
    toggleDropdown();
  }

  function showOlder() {
    if (!hasOlder || (isFetching && !hiddenPage)) return;
    focusAfterId.current = items.at(-1)?.id ?? null;
    setExpanded(true);
    if (!hiddenPage) void query.fetchNextPage({ cancelRefetch: false });
  }

  async function dismiss(id) {
    setActionError(false);
    const attempt = readAttempts.current;
    try {
      await api.delete(`/users/me/notifications/${id}`);
      if (readAttempts.current === attempt) {
        setUnreadFeed((feed) => feed?.items
          ? { items: feed.items.filter((item) => item.id !== id) }
          : feed);
      }
      await refreshInbox(client, userId);
    } catch {
      setActionError(true);
    }
  }

  return (
    <div
      ref={containerRef}
      className="relative shrink-0"
      onKeyDown={(event) => {
        if (event.key === "Escape" && isOpen) {
          closeDropdown();
          containerRef.current.querySelector("button")?.focus();
        }
      }}
    >
      <button
        type="button"
        aria-label={unread ? `${NOTICE_LABELS.notifications}. Непрочитанных: ${unread}` : NOTICE_LABELS.notifications}
        aria-controls={isOpen ? panelId : undefined}
        aria-expanded={isOpen}
        onClick={toggle}
        className="relative rounded-lg px-2 py-1.5 text-white hover:bg-white/10"
      >
        <Bell size={24} aria-hidden="true" />
        {unread > 0 && (
          <span
            className="absolute -top-0.5 -right-1 min-w-5 rounded-full bg-red-600 px-1 text-xs leading-5 font-bold text-white"
            aria-hidden="true"
          >
            {unread}
          </span>
        )}
      </button>
      <NoticePopups
        key={userId}
        {...{ userId, showDirection, today }}
        anchorRef={containerRef}
        latestId={data?.pages[0]?.latest_id}
        updatedAt={query.dataUpdatedAt}
      />
      {isOpen && (
        <section
          id={panelId}
          aria-label={NOTICE_LABELS.notifications}
          className="absolute top-full right-0 z-50 mt-2 w-[min(26rem,85vw)] rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          <h2 className="border-b border-slate-100 px-4 py-2 text-sm font-bold text-slate-900">
            {NOTICE_LABELS.notifications}
          </h2>
          <div className="max-h-96 overflow-y-auto">
            {(unreadFeed ? unreadFeed.loading : isPending) && (
              <p className="px-4 py-3 text-sm text-slate-600">
                {FEEDBACK_LABELS.loading}
              </p>
            )}
            {((unreadFeed ? unreadFeed.error : isError && !isFetchNextPageError) || actionError) && (
              <p role="alert" className="px-4 py-3 text-sm text-red-600">
                Не удалось обновить уведомления
              </p>
            )}
            {(unreadFeed ? unreadFeed.items : data) && items.length === 0 && (
              <p className="px-4 py-3 text-center text-sm text-slate-600">
                Нет уведомлений
              </p>
            )}
            <ul id={`${panelId}-list`} ref={listRef} className="divide-y divide-slate-100">
              {items.map((item) => (
                <NoticeRow
                  key={item.id}
                  item={item}
                  userId={userId}
                  showDirection={showDirection}
                  today={today}
                  fresh={!item.read_at || fresh.includes(item.id)}
                  onClose={closeDropdown}
                  onDismiss={dismiss}
                />
              ))}
            </ul>
          </div>
          {unreadFeed?.error && (
            <button type="button" onClick={() => void loadUnread(readAttempts.current)}
              className="w-full border-t border-slate-100 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-slate-50">
              Повторить загрузку
            </button>
          )}
          {!unreadFeed && (hasOlder || expanded) && (
            <button
              type="button"
              onClick={showOlder}
              aria-controls={`${panelId}-list`}
              aria-disabled={!hasOlder || (isFetching && !hiddenPage)}
              className="w-full rounded-b-xl border-t border-slate-100 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-slate-50 aria-disabled:cursor-default aria-disabled:text-slate-500"
            >
              {isFetchingNextPage
                ? FEEDBACK_LABELS.loading
                : !hasOlder
                  ? "Все уведомления показаны"
                  : isFetchNextPageError
                    ? "Повторить загрузку"
                    : "Показать ещё"}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
