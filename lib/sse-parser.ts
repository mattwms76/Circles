import type { RealtimeEvent } from "../server/realtime-bus";

/** Extracts complete SSE data payloads from a stream chunk buffer. Pure and testable. */
export function parseSseEvents(buffer: string): {
  events: RealtimeEvent[];
  rest: string;
} {
  const events: RealtimeEvent[] = [];
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  for (const part of parts) {
    for (const line of part.split("\n")) {
      if (!line.startsWith("data: ")) continue;
      try {
        const parsed = JSON.parse(line.slice(6)) as RealtimeEvent;
        if (parsed && typeof parsed.type === "string") events.push(parsed);
      } catch {
        // A malformed frame is dropped; the stream itself stays open.
      }
    }
  }
  return { events, rest };
}
