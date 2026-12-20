const visitorKey = "archflow_visitor_id";

// Only the visitor survives a reload. Every preview open gets its own heartbeat ID.
export function newPreviewSession(storage: Pick<Storage, "getItem" | "setItem">): string {
  let visitorId = storage.getItem(visitorKey);
  if (!visitorId) {
    visitorId = crypto.randomUUID();
    storage.setItem(visitorKey, visitorId);
  }
  return `${visitorId}_${crypto.randomUUID()}`;
}
