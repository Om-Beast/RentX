// fetch lets booking streams use the same bearer token as ordinary requests.
export async function readBookingEvents(id, token, signal, onUpdate) {
  let cursor = "";
  while (!signal.aborted) {
    try {
      const response = await fetch("/api/bookings/" + id + "/events", {
        signal,
        headers: {
          Authorization: "Bearer " + token,
          ...(cursor ? { "Last-Event-ID": cursor } : {}),
        },
      });
      if ([400, 401, 403, 404].includes(response.status)) return;
      if (response.ok && response.body) {
        const reader = response.body
          .pipeThrough(new TextDecoderStream())
          .getReader();
        try {
          let buffer = "";
          while (!signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += value;
            let end;
            while ((end = buffer.indexOf("\n\n")) >= 0) {
              const block = buffer.slice(0, end).split("\n");
              buffer = buffer.slice(end + 2);
              const line = block.find((l) => l.startsWith("data: "));
              const eventId = block.find((l) => l.startsWith("id: "));
              if (line && eventId && block.includes("event: booking")) {
                onUpdate(JSON.parse(line.slice(6)));
                cursor = eventId.slice(4);
              }
            }
          }
        } finally {
          reader.releaseLock();
        }
      }
    } catch {
      if (signal.aborted) return;
    }
    if (!signal.aborted)
      await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}
