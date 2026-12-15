"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** How close to the end (in px) still counts as "at the bottom": a thumb's wobble, not a deliberate scroll up. */
export const NEAR_BOTTOM_PX = 80;

export function isNearBottom(box: { scrollHeight: number; scrollTop: number; clientHeight: number }, slack = NEAR_BOTTOM_PX): boolean {
  return box.scrollHeight - box.scrollTop - box.clientHeight <= slack;
}

/**
 * A chat list that opens on its newest message and stays there (the app's chat opened at the top, NAT-050).
 *
 * - It starts pinned: the first messages to arrive (from the network or from the offline copy) put the view at the bottom.
 * - While pinned, anything that makes the list taller keeps it at the bottom: a new message, a photo that finishes
 *   loading, a voice note's player, the keyboard shrinking the box.
 * - Once the reader scrolls up more than a few pixels, it lets go: nothing moves their view, and "away" turns on so the
 *   chat can show a "jump to latest" button. Scrolling back down (or tapping the button) pins it again.
 * - A message the reader sends themselves always pins (call pin() before setting the new messages).
 * - Switching channel mounts a fresh list, so every channel opens at its latest message.
 *
 * `version` changes whenever the messages do (the count and the newest id).
 */
export function useStickToBottom(version: string, total = 0) {
  const listRef = useRef<HTMLOListElement | null>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  /** Messages (and call rows) that arrived while the reader was scrolled up. */
  const [unseen, setUnseen] = useState(0);
  const seenTotal = useRef(total);

  const snap = useCallback(() => {
    const box = listRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, []);
  const pin = useCallback(() => { pinned.current = true; setAway(false); setUnseen(0); }, []);
  const jumpToLatest = useCallback(() => { pin(); snap(); }, [pin, snap]);
  const onScroll = useCallback(() => {
    const box = listRef.current;
    if (!box) return;
    const near = isNearBottom(box);
    pinned.current = near;
    setAway(!near);
    if (near) setUnseen(0);
  }, []);
  /** A photo or a voice note finished loading inside the list: its height just changed. */
  const onMediaLoad = useCallback(() => { if (pinned.current) snap(); }, [snap]);

  // New messages (or the first ones): follow them when pinned.
  useLayoutEffect(() => {
    const added = total - seenTotal.current;
    seenTotal.current = total;
    if (pinned.current) { snap(); setUnseen(0); } else if (added > 0) setUnseen((n) => n + added);
  }, [version, total, snap]);
  // The box itself changing size (keyboard, rotation, the header or tab bar appearing) keeps a pinned list at the bottom.
  useEffect(() => {
    const box = listRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => { if (pinned.current) snap(); });
    watch.observe(box);
    return () => watch.disconnect();
  }, [version, snap]);

  return { listRef, away, unseen, pin, jumpToLatest, onScroll, onMediaLoad };
}
