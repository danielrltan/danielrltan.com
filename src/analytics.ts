declare global {
  interface Window {
    rumEvents?: [string, Record<string, unknown> | undefined][];
  }
}

export type AnalyticsEvent =
  | "section_view"
  | "nav_open"
  | "nav_jump"
  | "jump_to_top"
  | "project_open"
  | "project_link"
  | "project_video"
  | "project_file"
  | "work_expand"
  | "outbound_link"
  | "contact_email"
  | "resume_download"
  | "doodle_post";

export function track(
  event: AnalyticsEvent,
  data?: Record<string, unknown>,
): void {
  if (typeof window === "undefined") return;
  try {
    const q = (window.rumEvents ??= []);
    if (q.length < 1000) q.push([event, data]);
  } catch {
  }
}
