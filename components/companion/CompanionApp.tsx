[... earlier output omitted: 4906 lines, 281144 characters dropped from the start ...]
                background: mine ? "rgba(255,255,255,.18)" : "rgba(21,32,74,.06)",
                borderLeft: `3px solid ${mine ? "rgba(255,255,255,.6)" : GOLD}`,
                borderRadius: 8,
                padding: "5px 9px",
                marginBottom: 3,
                fontFamily: "Inter,sans-serif",
              }}
            >
              <span style={{ display: "block", fontSize: 11, fontWeight: 700, color: mine ? "rgba(255,255,255,.92)" : "#57534e" }}>
                {m.replyTo.from === side ? "You" : otherName}
              </span>
              <span style={{ display: "block", fontSize: 12, lineHeight: 1.35, color: mine ? "rgba(255,255,255,.85)" : MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {m.replyTo.text}
              </span>
            </button>
          );
          // Which day or activity this message was started from — set once,
          // when "Ask about this" opened the thread, so the reader does not
          // have to guess what a bare "Can we move this?" refers to.
          const itineraryTag = m.itineraryRef && (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 5, alignSelf: mine ? "flex-end" : "flex-start", marginBottom: 2, padding: "3px 9px 3px 7px", borderRadius: 999, background: "#FAF8F3", color: "#1F2E5C", fontSize: 11, fontWeight: 600 }}>
              <Icon name="suitcase" className="h-3 w-3" />
              {m.itineraryRef}
            </div>
          );
          return (
            <Fragment key={m.at || i}>
              {showDivider && (
                <div style={{ alignSelf: "center", margin: "6px 0 2px", font: "600 11px/1 Inter,sans-serif", color: FAINT, background: "rgba(21,32,74,.05)", padding: "5px 13px", borderRadius: 999 }}>
                  {dayLabel(m.at, lang)}
                </div>
              )}
              <div
                data-msg-at={m.at}
                onPointerDown={hasMenu ? (e) => onMsgPointerDown(e, m.at) : undefined}
                onPointerMove={hasMenu ? onMsgPointerMove : undefined}
                onPointerUp={hasMenu ? endMsgGesture : undefined}
                onPointerCancel={hasMenu ? endMsgGesture : undefined}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  // The message block caps at ~82% of the thread width and sits on
                  // its own side; the bubble inside sizes to its text against this
                  // definite width, so short and long messages both look right.
                  maxWidth: "82%",
                  alignSelf: mine ? "flex-end" : "flex-start",
                  alignItems: mine ? "flex-end" : "flex-start",
                  gap: 2,
                  background: jumpFlashAt === m.at ? "rgba(159, 212, 176,.18)" : "transparent",
                  borderRadius: 10,
                  transition: "background .5s ease",
                  // Hold to open actions, drag right to reply — let the browser
                  // keep vertical scrolling, we handle the horizontal drag.
                  touchAction: "pan-y",
                }}
              >
              {itineraryTag}
              {/* Who sent it — shown above the bubble for a named traveler's
                  message that isn't mine, so the advisor (and the rest of the
                  family) can tell one person's messages from another's. Your
                  own carry no label; an unnamed whole-trip client has none to
                  show. */}
              {!mine && m.senderName && (
                <span style={{ alignSelf: "flex-start", margin: "0 3px 1px", font: "700 11px/1 Inter,sans-serif", color: "#1F5C3C" }}>{m.senderName}</span>
              )}
              <div className="wg-msgrow" style={{ display: "flex", alignItems: "center", gap: 1, flexDirection: mine ? "row-reverse" : "row", maxWidth: "100%" }}>
                <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                  {quote}
                  {content}
                </div>
                {/* One "⋯" per message instead of Report/Edit/Delete spelled
                    out beside every bubble — the options a tap actually needs
                    sit in a small menu right against the message they act on,
                    rather than spread across the row under it. Centered on
                    the bubble (not bottom-aligned) so it visually belongs to
                    THIS message even when the bubble is tall — a photo or a
                    multi-line note — rather than drifting toward whatever
                    sits below it; dimmed until touched so a long thread of
                    bubbles doesn't read as a column of dots. */}
                {hasMenu && (
                  <button
                    onClick={() => openMenu(m.at)}
                    title="Message options"
                    aria-label="Message options"
                    aria-expanded={menuOpen}
                    aria-haspopup="menu"
                    /* GONE ON A PHONE, where holding the bubble opens the same
                       actions — WhatsApp and Signal show no per-message button
                       and neither do we there. Kept only on a hover device (a
                       desktop mouse), where it fades in on hover of its own row,
                       since there is no press-and-hold with a mouse. The CSS for
                       both is wg-msgdots / wg-msgrow in the style block below. */
                    className="wg-msgdots"
                    style={{ flex: "none", border: 0, background: "none", cursor: "pointer", padding: 8, margin: -6, color: FAINT, display: "flex", alignItems: "center" }}
                  >
                    <Icon name="more" className="h-3 w-3" />
                  </button>
                )}
              </div>
              {/* Reactions hang under the bubble, on the message's own side,
                  both people's showing. Tapping mine again removes it. */}
              {(m.reactions?.advisor || m.reactions?.client) && (
                <div style={{ display: "flex", gap: 4, marginTop: 1, flexDirection: mine ? "row-reverse" : "row" }}>
                  {(() => {
                    const counts = new Map<string, number>();
                    for (const e of [m.reactions?.advisor, m.reactions?.client]) if (e) counts.set(e, (counts.get(e) ?? 0) + 1);
                    return [...counts.entries()].map(([e, c]) => {
                      const isMine = m.reactions?.[side] === e;
                      return (
                        <button
                          key={e}
                          onClick={() => void react(m.at, e)}
                          aria-label={`${e} reaction${c > 1 ? `, ${c}` : ""}${isMine ? " — yours, tap to remove" : ""}`}
                          style={{ display: "inline-flex", alignItems: "center", gap: 3, cursor: "pointer", border: `1px solid ${isMine ? GOLD : "rgba(21,32,74,.12)"}`, background: isMine ? "rgba(159, 212, 176,.14)" : "#ffffff", borderRadius: 999, padding: "1px 6px 1px 5px", boxShadow: "0 1px 2px rgba(21,32,74,.08)" }}
                        >
                          <span style={{ fontSize: 13, lineHeight: 1.4 }}>{e}</span>
                          {c > 1 && <span style={{ fontSize: 11, fontWeight: 600, color: MUTED }}>{c}</span>}
                        </button>
                      );
                    });
                  })()}
                </div>
              )}
              {/* Time under every message, the way a messenger shows it — with
                  the sent/read tick on the last one I sent (gold once it's been
                  read), not repeated down the thread. */}
              {!m.deletedAt && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "1px 5px 0", fontSize: 10.5, color: FAINT }}>
                  {msgTime(m.at, lang)}
                  {mine && m.at === lastMineAt && (
                    <span style={{ display: "inline-flex", color: seenRead ? GOLD : FAINT }}>
                      <Icon name={seenRead ? "check-check" : "check"} className="h-3 w-3" />
                    </span>
                  )}
                </span>
              )}
              </div>
            </Fragment>
          );
        })}
        {otherTyping && (
          <div style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 4, background: "#ffffff", borderRadius: "14px 14px 14px 4px", padding: "12px 16px", boxShadow: "0 1px 2px rgba(21,32,74,.08)" }}>
            {[0, 1, 2].map((n) => (
              <span
                key={n}
                style={{ width: 6, height: 6, borderRadius: 6, background: "#a8a29e", animation: "wgPulse 1.1s ease-in-out infinite", animationDelay: `${n * 0.15}s` }}
              />
            ))}
          </div>
        )}
      </div>
      {note && (
        <div style={{ flexShrink: 0, textAlign: "center", font: "400 12px/1.5 Inter,sans-serif", color: "var(--accent-text)", background: "#FAF8F3", padding: "8px 14px" }}>{note}</div>
      )}

      {/* A picked photo, video or voice note sits here for review — nothing has
          gone anywhere yet. This replaces the ordinary input row until it is
          sent or cancelled, so there is never a question of which one a tap
          on "↑" would act on. */}
      {staged ? (
        <div style={{ flexShrink: 0, position: "sticky", bottom: 0, background: CREAM, borderTop: "1px solid rgba(21,32,74,.08)", padding: "12px 14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: "none", width: 56, height: 56, borderRadius: 12, overflow: "hidden", background: "var(--color-surface-muted)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {staged.kind === "image" && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={staged.previewUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              )}
              {staged.kind === "video" && (
                <video src={staged.previewUrl} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              )}
              {staged.kind === "audio" && (
                <span style={{ color: ICON_BLUE }}>
                  <Icon name="microphone" className="h-6 w-6" strokeWidth={1.4} />
                </span>
              )}
              {staged.kind === "file" && (
                <span style={{ color: ICON_BLUE }}>
                  <DocGlyph size={26} />
                </span>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: INK, textTransform: "capitalize" }}>{staged.noun} ready to send</span>
              {staged.kind === "audio" && <audio src={staged.previewUrl} controls style={{ height: 30, width: 200, maxWidth: "100%" }} />}
              {staged.kind === "file" && staged.fileName && (
                <span style={{ fontSize: 11.5, color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{staged.fileName}</span>
              )}
            </div>
            <button onClick={clearStaged} disabled={sending} title="Discard" aria-label="Discard" className="wg-warm" style={{ flex: "none", border: "1px solid rgba(21,32,74,.16)", background: "#ffffff", color: ICON_BLUE, cursor: "pointer", width: 36, height: 36, borderRadius: 12, padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
          <div style={{ display: "flex", gap: 9, alignItems: "center" }}>
            {staged.kind !== "audio" && (
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendStaged(); } }}
                placeholder="Add a caption (optional)…"
                // 16px, not 14: iOS Safari auto-zooms the whole page into any
                // text input under 16px the moment it is focused, which is
                // exactly what reads as the screen "jumping" when the
                // keyboard opens.
                style={{ flex: 1, minWidth: 0, border: "1px solid rgba(21,32,74,.16)", background: "#ffffff", borderRadius: 14, padding: "14px 17px", fontFamily: "Inter,sans-serif", fontSize: 16, color: INK, outline: "none" }}
              />
            )}
            <button onClick={() => sendStaged()} disabled={sending} aria-label="Send" className="wg-press" style={{ flex: staged.kind === "audio" ? 1 : "none", border: 0, cursor: "pointer", background: GOLD, color: ON_GOLD, height: 46, minWidth: 46, borderRadius: staged.kind === "audio" ? 14 : "50%", fontSize: 14, fontWeight: 700, padding: staged.kind === "audio" ? "0 20px" : 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, opacity: sending ? 0.6 : 1 }}>
              {staged.kind === "audio" ? "Send voice note" : <Icon name="send" className="h-[20px] w-[20px]" strokeWidth={1.9} />}
            </button>
          </div>
        </div>
      ) : stagedLocation ? (
        // A location fix held for review — the same confirm-before-send
        // shape a photo gets, so finding where the phone is can never itself
        // be the act of telling the other side.
        <div style={{ flexShrink: 0, position: "sticky", bottom: 0, background: CREAM, borderTop: "1px solid rgba(21,32,74,.08)", padding: "12px 14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ flex: "none", width: 56, height: 56, borderRadius: 12, background: "#FAF8F3", color: "#1F2E5C", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Icon name="map-pin" className="h-6 w-6" strokeWidth={1.4} />
            </div>
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: INK }}>
                {"address" in stagedLocation ? stagedLocation.label : "Your location"}, ready to send
              </span>
              <span style={{ fontSize: 11.5, color: MUTED }}>
                {"address" in stagedLocation ? stagedLocation.address : `${stagedLocation.lat.toFixed(4)}, ${stagedLocation.lng.toFixed(4)}`}
              </span>
            </div>
            <button onClick={() => setStagedLocation(null)} disabled={sending} title="Discard" aria-label="Discard" className="wg-warm" style={{ flex: "none", border: "1px solid rgba(21,32,74,.16)", background: "#ffffff", color: ICON_BLUE, cursor: "pointer", width: 36, height: 36, borderRadius: 12, padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
          <button onClick={() => sendStagedLocation()} disabled={sending} className="wg-press" style={{ border: 0, cursor: "pointer", background: GOLD, color: ON_GOLD, height: 46, borderRadius: 14, fontSize: 14, fontWeight: 700, opacity: sending ? 0.6 : 1 }}>
            Send location
          </button>
        </div>
      ) : (
        <div style={{ flexShrink: 0, background: "rgba(213, 206, 195,.82)", backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)", borderTop: "1px solid rgba(21,32,74,.06)", padding: "10px 12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          {editingAt && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11.5, color: MUTED, padding: "0 2px" }}>
              <span>Editing your message</span>
              <button onClick={cancelEdit} className="wg-link" style={{ border: 0, background: "none", cursor: "pointer", ...TAP_INLINE, fontSize: 11.5, color: FAINT }}>Cancel</button>
            </div>
          )}
          {replyingTo && !editingAt && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, background: "rgba(21,32,74,.05)", borderLeft: `3px solid ${GOLD}`, borderRadius: 8, padding: "6px 9px" }}>
              <div style={{ minWidth: 0, overflow: "hidden" }}>
                <span style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#57534e" }}>
                  Replying to {replyingTo.from === side ? "yourself" : otherName}
                </span>
                <span style={{ display: "block", fontSize: 12, color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {replyingTo.text || (replyingTo.kind && replyingTo.kind !== "text" ? replyingTo.kind : "")}
                </span>
              </div>
              <button onClick={() => setReplyingTo(null)} title="Cancel reply" aria-label="Cancel reply" className="wg-link" style={{ flex: "none", border: 0, background: "none", cursor: "pointer", color: FAINT, display: "flex" }}>
                <Icon name="close" className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {itineraryRef && !editingAt && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, background: "#FAF8F3", borderRadius: 8, padding: "6px 9px" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, fontSize: 12, fontWeight: 600, color: "#1F2E5C", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                <Icon name="suitcase" className="h-3.5 w-3.5" />
                {itineraryRef}
              </span>
              <button onClick={() => setItineraryRef(null)} title="Remove" aria-label="Remove" className="wg-link" style={{ flex: "none", border: 0, background: "none", cursor: "pointer", color: "#1F2E5C", display: "flex" }}>
                <Icon name="close" className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: "none" }} onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ""; }} />
            {/* The one input that asks for the camera itself (capture), so the
                menu's "Camera" takes a fresh photo while the bar's Photos button
                and the menu's "Photo" open the gallery. */}
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ""; }} />
            <input ref={videoRef} type="file" accept="video/mp4,video/quicktime,video/webm" style={{ display: "none" }} onChange={(e) => { pickVideo(e.target.files?.[0]); e.target.value = ""; }} />
            <input ref={docRef} type="file" accept="application/pdf" style={{ display: "none" }} onChange={(e) => { pickDocument(e.target.files?.[0]); e.target.value = ""; }} />
            {/* One rounded input bar — attach on the left, the growing field, a
                camera on the right — with the round voice/send button beside it,
                the WhatsApp / Signal shape. */}
            <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "flex-end", gap: 1, background: "#ffffff", border: "1px solid rgba(16, 47, 53,.08)", borderRadius: 24, boxShadow: "0 1px 3px rgba(16, 47, 53,.05)", padding: "2px 4px 2px 3px" }}>
              {!editingAt && !chat.privateInvite && (
                <div ref={attachMenuRef} style={{ position: "relative", flex: "none" }}>
                  <button
                    onClick={() => setAttachOpen((o) => !o)}
                    disabled={sending || recording}
                    title="Attach"
                    aria-label="Attach a photo, video, document or location"
                    aria-expanded={attachOpen}
                    style={{ border: 0, background: "none", color: ICON_BLUE, cursor: "pointer", width: 38, height: 42, borderRadius: 12, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: sending || recording ? 0.6 : 1 }}
                  >
                    <Icon name="paperclip" className="h-[21px] w-[21px]" />
                  </button>
                  {attachOpen && (
                    <div
                      role="menu"
                      style={{
                        position: "absolute",
                        bottom: "100%",
                        left: 0,
                        marginBottom: 6,
                        zIndex: 5,
                        minWidth: 168,
                        borderRadius: 12,
                        border: "1px solid rgba(21,32,74,.12)",
                        background: "#ffffff",
                        boxShadow: "0 10px 26px rgba(21,32,74,.16)",
                        overflow: "hidden",
                      }}
                    >
                      <button role="menuitem" onClick={() => { setAttachOpen(false); fileRef.current?.click(); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", border: 0, background: "none", cursor: "pointer", padding: "11px 14px", fontSize: 13.5, color: INK }}>
                        <Icon name="image" className="h-4 w-4" /> Photo library
                      </button>
                      <button role="menuitem" onClick={() => { setAttachOpen(false); videoRef.current?.click(); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", border: 0, background: "none", cursor: "pointer", padding: "11px 14px", fontSize: 13.5, color: INK }}>
                        <Icon name="video" className="h-4 w-4" /> Video
                      </button>
                      <button role="menuitem" onClick={() => { setAttachOpen(false); docRef.current?.click(); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", border: 0, background: "none", cursor: "pointer", padding: "11px 14px", fontSize: 13.5, color: INK }}>
                        <DocGlyph /> Document
                      </button>
                      <button role="menuitem" onClick={() => { setAttachOpen(false); setLocationPickerOpen(true); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", border: 0, background: "none", cursor: "pointer", padding: "11px 14px", fontSize: 13.5, color: INK }}>
                        <Icon name="map-pin" className="h-4 w-4" /> Location
                      </button>
                      <button role="menuitem" onClick={() => { setAttachOpen(false); setPollComposeOpen(true); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", border: 0, background: "none", cursor: "pointer", padding: "11px 14px", fontSize: 13.5, color: INK }}>
                        <PollGlyph /> Poll
                      </button>
                    </div>
                  )}
                </div>
              )}
              <textarea
                ref={draftRef}
                rows={1}
                value={draft}
                dir="auto"
                onChange={(e) => { setDraft(e.target.value); noteTyping(); }}
                onFocus={() => { setComposerFocused(true); requestAnimationFrame(() => pinToBottomIfNear()); }}
                onBlur={() => setComposerFocused(false)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                placeholder={editingAt ? "Edit your message…" : side === "advisor" ? (chat.privateInvite ? "Reply to your traveler…" : "Reply to your client…") : `Message ${otherName}…`}
                // 16px, not 14: iOS Safari auto-zooms the whole page into any
                // text input under 16px the moment it is focused, which is
                // exactly what reads as the screen "jumping" when the keyboard
                // opens. Grows with what is typed (see the effect above),
                // rather than staying squashed to one line.
                style={{ flex: 1, minWidth: 0, resize: "none", overflow: "auto", border: 0, background: "none", borderRadius: 0, padding: "11px 6px 11px 8px", fontFamily: "Inter,sans-serif", fontSize: 16, lineHeight: 1.4, color: INK, outline: "none", boxShadow: "none", WebkitAppearance: "none", WebkitTapHighlightColor: "transparent" }}
              />
              {!editingAt && !chat.privateInvite && (
                <button
                  onClick={() => cameraRef.current?.click()}
                  disabled={sending || recording}
                  title="Camera"
                  aria-label="Take a photo with the camera"
                  style={{ flex: "none", border: 0, background: "none", color: ICON_BLUE, cursor: "pointer", width: 38, height: 42, borderRadius: 12, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: sending || recording ? 0.6 : 1 }}
                >
                  <Icon name="camera" className="h-[20px] w-[20px]" />
                </button>
              )}
            </div>
            {/* One round button that morphs — the voice-note mic while the field
                is empty, a red stop while recording, the send arrow the moment
                there is something to send (or an edit to save). */}
            {recording ? (
              <button onClick={() => stopRecording()} title="Stop recording" aria-label="Stop recording" style={{ flex: "none", border: 0, cursor: "pointer", background: "#b5442e", color: "#fff", width: 46, height: 46, borderRadius: "50%", padding: 0, display: "flex", alignItems: "center", justifyContent: "center", animation: "wgPulse 1.1s ease-in-out infinite" }}>
                <Icon name="stop" className="h-[19px] w-[19px]" />
              </button>
            ) : draft.trim() || editingAt || chat.privateInvite ? (
              <button onClick={() => send()} disabled={sending || (!draft.trim() && !editingAt)} title="Send" aria-label="Send" className="wg-press" style={{ flex: "none", border: 0, cursor: "pointer", background: GOLD, color: ON_GOLD, width: 46, height: 46, borderRadius: "50%", padding: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: sending ? 0.6 : 1 }}>
                {editingAt ? <Icon name="check" className="h-[21px] w-[21px]" strokeWidth={2.4} /> : <Icon name="send" className="h-[20px] w-[20px]" strokeWidth={1.9} />}
              </button>
            ) : (
              <button onClick={() => void startRecording()} disabled={sending} title="Record a voice note" aria-label="Record a voice note" className="wg-press" style={{ flex: "none", border: 0, cursor: "pointer", background: GOLD, color: ON_GOLD, width: 46, height: 46, borderRadius: "50%", padding: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: sending ? 0.6 : 1 }}>
                <Icon name="microphone" className="h-[20px] w-[20px]" />
              </button>
            )}
          </div>
        </div>
      )}
      {/* Message actions — the WhatsApp long-press sheet: a full-width dim over
          the thread, the reaction row floating as its own pill (so the six
          emoji can never be clipped by a bubble's edge the way an anchored
          dropdown was), and the actions listed below it. Opened by holding a
          bubble or tapping its "⋯". Scoped to the phone frame, like the photo
          viewer. */}
      {menuOpenAt && (() => {
        const m = messages.find((x) => x.at === menuOpenAt);
        if (!m || m.deletedAt) return null;
        const mine = m.from === side;
        const canEdit = mine && (m.kind ?? "text") === "text";
        const item: CSSProperties = { display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", border: 0, background: "none", cursor: "pointer", padding: "13px 18px", fontSize: 14.5, color: INK };
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Message options"
            onClick={() => { if (swallowNextOverlayTapRef.current) { swallowNextOverlayTapRef.current = false; return; } setMenuOpenAt(null); }}
            style={{ position: "absolute", inset: 0, zIndex: 28, background: "rgba(15,20,25,.34)", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: mine ? "flex-end" : "flex-start", gap: 12, padding: "0 16px" }}
          >
            <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", gap: 2, background: "#ffffff", borderRadius: 999, padding: "7px 9px", boxShadow: "0 14px 38px rgba(15,20,25,.3)", animation: "wgIn .16s ease both" }}>
              {REACTION_EMOJIS.map((e) => (
                <button
                  key={e}
                  onClick={() => { void react(m.at, e); setMenuOpenAt(null); }}
                  aria-label={m.reactions?.[side] === e ? `Remove ${e} reaction` : `React ${e}`}
                  className="wg-fade"
                  style={{ border: 0, cursor: "pointer", background: m.reactions?.[side] === e ? "rgba(159, 212, 176,.18)" : "none", borderRadius: 999, fontSize: 25, lineHeight: 1, padding: "6px 7px" }}
                >
                  {e}
                </button>
              ))}
            </div>
            <div onClick={(e) => e.stopPropagation()} role="menu" style={{ minWidth: 210, maxWidth: "86%", borderRadius: 16, background: "#ffffff", boxShadow: "0 14px 38px rgba(15,20,25,.3)", overflow: "hidden", animation: "wgIn .18s ease both" }}>
              <button role="menuitem" className="wg-warm" onClick={() => { startReply(m); setMenuOpenAt(null); }} style={item}>
                <Icon name="reply" className="h-[18px] w-[18px]" /> Reply
              </button>
              {canEdit && (
                <button role="menuitem" className="wg-warm" onClick={() => { startEdit(m); setMenuOpenAt(null); }} style={item}>
                  <Icon name="pencil" className="h-[18px] w-[18px]" /> Edit
                </button>
              )}
              {!mine && (
                reported[m.at] ? (
                  <span style={{ ...item, color: FAINT, cursor: "default" }}><Icon name="flag" className="h-[18px] w-[18px]" /> Reported</span>
                ) : (
                  <button role="menuitem" className="wg-warm" onClick={() => { void report(m.at); setMenuOpenAt(null); }} style={item}>
                    <Icon name="flag" className="h-[18px] w-[18px]" /> Report
                  </button>
                )
              )}
              {mine && (
                <button role="menuitem" className="wg-warm" onClick={() => { setMenuOpenAt(null); void deleteMine(m.at); }} style={{ ...item, color: "#b5442e" }}>
                  <Icon name="trash" className="h-[18px] w-[18px]" /> Delete
                </button>
              )}
            </div>
          </div>
        );
      })()}
      {/* The map location picker — a full-panel overlay over the thread, like
          WhatsApp's own location screen. Staging (not sending) on pick, so the
          same confirm-before-send bar every attachment gets still applies. */}
      {locationPickerOpen && (
        <LocationPicker
          places={places}
          onClose={() => setLocationPickerOpen(false)}
          onPickPin={(loc) => { setLocationPickerOpen(false); setStagedLocation({ lat: loc.lat, lng: loc.lng, label: "Pinned location" }); }}
          onUseCurrent={() => { setLocationPickerOpen(false); pickLocation(); }}
          onPickPlace={(p) => { setLocationPickerOpen(false); pickPlaceLocation(p); }}
        />
      )}
      {pollComposeOpen && <PollComposer onSend={sendPoll} onClose={() => setPollComposeOpen(false)} />}
      {/* A photo opened full-size, over the whole chat panel — scoped to the
          phone frame (position: absolute against the relatively-positioned
          root above), not the whole browser viewport. */}
      {viewerMedia && <MediaViewer item={viewerMedia} shareId={chat.shareId} onClose={() => setViewerMedia(null)} />}
    </div>
  );
}

type InboxConvo = {
  shareId: string;
  name: string;
  client: string;
  count: number;
  lastText: string;
  lastKind: "text" | "image" | "video" | "audio" | "file" | "location" | "poll" | null;
  lastFrom: ChatSide | null;
  lastAt: string;
};

// What the list shows when the last message carries no text of its own — a
// photo, a voice note, a location. The glyph is the SAME one the paperclip
// menu uses for that kind (Icon / DocGlyph / PollGlyph), never a colored
// emoji, so the two read as one app.
const INBOX_KIND_META: Record<string, { glyph: ReactNode; label: string }> = {
  image: { glyph: <Icon name="image" className="h-3.5 w-3.5" />, label: "Photo" },
  video: { glyph: <Icon name="video" className="h-3.5 w-3.5" />, label: "Video" },
  audio: { glyph: <Icon name="microphone" className="h-3.5 w-3.5" />, label: "Voice message" },
  file: { glyph: <DocGlyph size={13} />, label: "Document" },
  location: { glyph: <Icon name="map-pin" className="h-3.5 w-3.5" />, label: "Location" },
  poll: { glyph: <PollGlyph size={13} />, label: "Poll" },
};

/**
 * The advisor's inbox — one conversation per client they have shared a trip
 * with. Tap one to open that thread; every client is its own chat, and this is
 * the one place they all live.
 */
/**
 * True when the viewport matches `query` — the one bit of "am I on a desktop"
 * the app reads, so a screen can lay itself out as a real web page on a computer
 * and a phone screen on a phone. SSR and the first paint report false (the phone
 * layout), then it corrects on the client; a layout that flips once on load is
 * fine, a hydration mismatch is not.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  );
}

export function AdvisorInbox({
  pendingShare,
  onPendingShareUsed,
  onComposerFocus,
  openShareId,
  subject,
  onSubjectUsed,
  places = [],
}: {
  /** A place shared in from outside, waiting for the advisor to pick which
   *  client's thread it belongs in. */
  pendingShare?: string | null;
  onPendingShareUsed?: () => void;
  /** Bubbled up from the open thread's composer so the shell can pull the
   *  bottom tab bar out of the way while the advisor is typing. */
  onComposerFocus?: (focused: boolean) => void;
  /** The share token of the trip the advisor is viewing. When the advisor taps
   *  "Ask about this" on that trip, we open THIS conversation straight away
   *  rather than making them find it in the list. */
  openShareId?: string;
  /** The attraction tapped through "Ask about this", to pin to the message and
   *  hand to the opened thread. */
  subject?: string | null;
  onSubjectUsed?: () => void;
  /** Stops from the viewed trip that can be shared by address, for the open
   *  thread's Location button. */
  places?: { label: string; address: string }[];
}) {
  const serif = "Georgia,'Times New Roman',serif";
  const [convos, setConvos] = useState<InboxConvo[] | null>(null);
  const [open, setOpen] = useState<InboxConvo | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  // Which conversation's "⋯" menu is open, and which are pinned to the top —
  // pinning is a per-device convenience, kept in the browser like a read
  // marker, not a shared setting.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [pinned, setPinned] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem("wg-inbox-pinned") || "[]") as string[]); } catch { return new Set(); }
  });
  function togglePin(shareId: string) {
    setPinned((prev) => {
      const next = new Set(prev);
      if (next.has(shareId)) next.delete(shareId); else next.add(shareId);
      try { localStorage.setItem("wg-inbox-pinned", JSON.stringify([...next])); } catch { /* private mode */ }
      return next;
    });
    setMenuFor(null);
  }

  // The advisor's OWN name for a conversation. Kept on the device, like the pin
  // — it is the advisor's private label ("The Harpers — honeymoon"), never sent
  // anywhere, so the client always sees the advisor's own name on their side,
  // never whatever the advisor filed them under. Empty falls back to the
  // client's name, then the trip name.
  const [names, setNames] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("wg-inbox-names") || "{}") as Record<string, string>; } catch { return {}; }
  });
  const nameOf = (c: InboxConvo) => names[c.shareId] || c.client || c.name;
  // The conversation whose rename box is open.
  const [renaming, setRenaming] = useState<InboxConvo | null>(null);
  function saveName(shareId: string, raw: string) {
    setNames((prev) => {
      const next = { ...prev };
      const t = raw.trim();
      if (t) next[shareId] = t; else delete next[shareId];
      try { localStorage.setItem("wg-inbox-names", JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }

  // Long-press a conversation to open its actions — no per-row button, the way
  // WhatsApp's list reads. A press that turns into the menu swallows the tap
  // that would otherwise open the thread on finger-up.
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressFired = useRef(false);
  // Lifting the finger after a long-press fires a click on whatever is now
  // under it — the sheet's own dim backdrop — which would slam it shut again.
  // This eats that one tap.
  const swallowTap = useRef(false);
  function onRowDown(c: InboxConvo) {
    pressFired.current = false;
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = setTimeout(() => {
      pressFired.current = true;
      swallowTap.current = true;
      setTimeout(() => { swallowTap.current = false; }, 600);
      setMenuFor(c.shareId);
    }, 450);
  }
  function endPress() {
    if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null; }
  }
  function onRowClick(c: InboxConvo) {
    if (pressFired.current) { pressFired.current = false; return; }
    setOpen(c);
  }

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/companion/chats", { cache: "no-store" });
      if (!r.ok) {
        setConvos((prev) => prev ?? []); // don't hang on "Loading…" if the first read fails
        return;
      }
      const d = await r.json();
      setConvos(Array.isArray(d.conversations) ? d.conversations : []);
    } catch {
      setConvos((prev) => prev ?? []);
    }
  }, []);

  // Clears the talk, not the trip or the client's link — they can still open
  // it and pick up a conversation, just as empty as the day it opened.
  async function deleteConvo(shareId: string) {
    if (!window.confirm("Delete this conversation? Every message is cleared — the client keeps their link and can still message you.")) return;
    setDeleting(shareId);
    try {
      const r = await fetch("/api/companion/chats", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ share: shareId }),
      });
      if (r.ok) {
        setConvos((prev) => (prev ? prev.map((c) => (c.shareId === shareId ? { ...c, count: 0, lastText: "", lastFrom: null, lastAt: "" } : c)) : prev));
      }
    } finally {
      setDeleting(null);
    }
  }

  // Async wrapper rather than a bare call from the effect body: a bare call
  // enters it synchronously, which the rule counts as a setState during the
  // effect.
  useEffect(() => {
    let active = true;
    void (async () => {
      if (active) await load();
    })();
    const t = setInterval(() => void load(), 8000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [load]);

  // "Ask about this" on the viewed trip: jump straight into that client's
  // thread rather than dropping the advisor on the list to hunt for it. Only
  // when a subject is actually pending (the advisor tapped it) and a matching
  // conversation exists — otherwise the inbox shows as normal. Once opened, the
  // thread's own subject wiring pins the attraction and clears it.
  //
  // Done as a render-phase value-change (not an effect) so it lands in the same
  // paint the list arrives in — the advisor never sees the inbox flash before
  // the thread opens. The key is null until the list is here with a pending
  // subject, so it fires the once, when the list loads.
  const autoOpenKey = !open && subject && openShareId && convos ? openShareId : null;
  useOnValueChange(autoOpenKey, () => {
    if (!autoOpenKey || !convos) return;
    const match = convos.find((c) => c.shareId === autoOpenKey);
    if (match) setOpen(match);
  });

  // A computer gets a two-pane inbox — the conversation list beside the open
  // thread — so an advisor at their office desk reads and replies on the whole
  // screen; a phone keeps the one-at-a-time swap. Same data, same actions, laid
  // out for the screen it is on.
  const isWide = useMediaQuery("(min-width: 900px)");

  // The open thread, with or without the phone's back button (a computer shows
  // both panes, so there is nothing to go "back" to).
  const threadPanel = (withBack: boolean) =>
    open ? (
      <div style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column", animation: "wgIn .28s ease both" }}>
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, borderBottom: "1px solid rgba(21,32,74,.08)", background: "var(--color-surface-muted)", padding: "12px 16px" }}>
          {withBack && (
            <button onClick={() => setOpen(null)} aria-label="Back to conversations" className="wg-fade" style={{ border: 0, background: "none", cursor: "pointer", fontSize: 15, color: "#57534e", padding: 0, display: "flex" }}>←</button>
          )}
          <span style={{ font: `400 17px/1.1 ${serif}` }}>{nameOf(open)}</span>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
          <LiveChat
            chat={{ shareId: open.shareId, side: "advisor", advisorName: nameOf(open) }}
            initialDraft={pendingShare}
            onInitialDraftUsed={onPendingShareUsed}
            onComposerFocus={onComposerFocus}
            subject={open.shareId === openShareId ? subject : null}
            onSubjectUsed={onSubjectUsed}
            places={open.shareId === openShareId ? places : []}
          />
        </div>
      </div>
    ) : null;

  const overlays = (
    <>
      {/* Long-press actions — a sheet, since there is no per-row button to hang
          a menu off any more. Pin, Rename (the advisor's own private label) and
          Delete. */}
      {menuFor && (() => {
        const c = (convos ?? []).find((x) => x.shareId === menuFor);
        if (!c) return null;
        const isPinned = pinned.has(c.shareId);
        const item: CSSProperties = { display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", border: 0, background: "none", cursor: "pointer", padding: "14px 18px", fontSize: 14.5, color: INK };
        return (
          <div
            onPointerDown={() => { swallowTap.current = false; }}
            onClick={() => { if (swallowTap.current) { swallowTap.current = false; return; } setMenuFor(null); }}
            style={{ position: "fixed", inset: 0, zIndex: 40, background: "rgba(15,20,25,.4)", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}
          >
            <div onClick={(e) => e.stopPropagation()} style={{ background: CREAM, borderRadius: "20px 20px 0 0", padding: "8px 8px calc(8px + env(safe-area-inset-bottom))", animation: "wgIn .2s ease both" }}>
              <div style={{ padding: "10px 18px 8px", font: `400 15px/1.1 ${serif}`, color: "#57534e", borderBottom: "1px solid rgba(21,32,74,.08)" }}>{nameOf(c)}</div>
              <button role="menuitem" className="wg-warm" onClick={() => togglePin(c.shareId)} style={item}>
                <Icon name="map-pin" className="h-[18px] w-[18px]" /> {isPinned ? "Unpin" : "Pin to top"}
              </button>
              <button role="menuitem" className="wg-warm" onClick={() => { setMenuFor(null); setRenaming(c); }} style={item}>
                <Icon name="pencil" className="h-[18px] w-[18px]" /> Rename
              </button>
              <button role="menuitem" className="wg-warm" onClick={() => { setMenuFor(null); void deleteConvo(c.shareId); }} disabled={deleting === c.shareId} style={{ ...item, color: "#b5442e", opacity: deleting === c.shareId ? 0.5 : 1 }}>
                <Icon name="trash" className="h-[18px] w-[18px]" /> Delete conversation
              </button>
            </div>
          </div>
        );
      })()}

      {/* Rename — the advisor's own name for this conversation, kept on the
          device. The client never sees it; on their side the chat stays the
          advisor's own name. */}
      {renaming && (
        <RenameConversation
          initial={nameOf(renaming)}
          fallback={renaming.client || renaming.name}
          onSave={(v) => { saveName(renaming.shareId, v); setRenaming(null); }}
          onClose={() => setRenaming(null)}
        />
      )}
    </>
  );

  const listBody = (
    <>
      {pendingShare && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, font: "400 11.5px/1 ui-monospace,Menlo,monospace", color: "#1F2E5C", background: "#FAF8F3", padding: "10px 14px", borderRadius: 14 }}>
          <Icon name="map-pin" className="h-3.5 w-3.5" /> Shared in — tap a client below to send it
        </div>
      )}
      {convos === null && <div style={{ padding: 20, textAlign: "center", fontSize: 13, color: FAINT }}>Loading…</div>}
      {convos && convos.length === 0 && (
        <div style={{ padding: "8px 6px", display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ font: `400 19px/1.2 ${serif}` }}>No conversations yet.</span>
          <span style={{ fontSize: 13.5, lineHeight: 1.5, color: "#57534e", textWrap: "pretty" }}>Create a client app link on a trip in the planner and share it. When the client opens it, your chat with them appears here.</span>
        </div>
      )}
      {[...(convos ?? [])]
        .sort((a, b) => {
          const pa = pinned.has(a.shareId) ? 1 : 0;
          const pb = pinned.has(b.shareId) ? 1 : 0;
          if (pa !== pb) return pb - pa;
          return (b.lastAt || "").localeCompare(a.lastAt || "");
        })
        .map((c) => {
        // The last line, the way a messenger's list reads it: the text if there
        // is any, else what the last message WAS — a small glyph and a word for
        // a photo / voice note / location, drawn from the SAME icon set as the
        // paperclip menu (not a colored emoji), in the muted preview tone. Only
        // a truly empty thread says "No messages yet". "You: " when the advisor
        // sent it.
        const you = c.lastFrom === "advisor" ? "You: " : "";
        const kp = !c.lastText && c.lastKind ? INBOX_KIND_META[c.lastKind] : null;
        const isPinned = pinned.has(c.shareId);
        // One row, no side button — hold it for actions, tap it to open. The
        // whole row is the target, the way a messenger's list works.
        return (
          <button
            key={c.shareId}
            onClick={() => onRowClick(c)}
            onPointerDown={() => onRowDown(c)}
            onPointerUp={endPress}
            onPointerLeave={endPress}
            onPointerCancel={endPress}
            onContextMenu={(e) => { e.preventDefault(); setMenuFor(c.shareId); }}
            className="wg-warm"
            style={{ width: "100%", textAlign: "left", cursor: "pointer", border: "1px solid rgba(21,32,74,.08)", background: "#ffffff", borderRadius: 16, padding: "15px 16px", display: "flex", alignItems: "center", gap: 13, touchAction: "pan-y" }}
          >
            <span style={{ flex: "none", width: 42, height: 42, borderRadius: 12, background: "#FAF8F3", display: "flex", alignItems: "center", justifyContent: "center", font: `400 18px/1 ${serif}`, color: "#1F2E5C" }}>{(nameOf(c) || "?").charAt(0).toUpperCase()}</span>
            <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontSize: 15.5, fontWeight: 600, lineHeight: 1.25, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center", gap: 6 }}>
                {isPinned && <Icon name="map-pin" className="h-3.5 w-3.5" aria-label="Pinned" />}
                {nameOf(c)}
              </span>
              <span style={{ fontSize: 12.5, color: MUTED, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center", gap: 4 }}>
                {!c.lastAt ? (
                  "No messages yet"
                ) : c.lastText ? (
                  `${you}${c.lastText}`
                ) : kp ? (
                  <>
                    {you}
                    <span style={{ flexShrink: 0, display: "inline-flex", color: FAINT }}>{kp.glyph}</span>
                    {kp.label}
                  </>
                ) : (
                  `${you}Message`
                )}
              </span>
            </span>
            {c.count > 0 && <span aria-label={`${c.count} unread`} style={{ flex: "none", minWidth: 20, height: 20, padding: "0 6px", borderRadius: 999, background: GOLD, color: ON_GOLD, fontSize: 11.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{c.count}</span>}
          </button>
        );
      })}

    </>
  );

  if (isWide) {
    return (
      <div style={{ height: "100%", minHeight: 0, display: "flex", position: "relative", animation: "wgIn .28s ease both" }}>
        <div className="wg-scroll" style={{ width: 340, flex: "none", minHeight: 0, overflowY: "auto", borderRight: "1px solid rgba(21,32,74,.1)", background: "var(--color-canvas)" }}>
          <div style={{ padding: "16px 14px 28px", display: "flex", flexDirection: "column", gap: 10 }}>{listBody}</div>
        </div>
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", background: CREAM }}>
          {open ? (
            threadPanel(false)
          ) : (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center", color: FAINT, fontSize: 14 }}>
              Select a conversation to read and reply.
            </div>
          )}
        </div>
        {overlays}
      </div>
    );
  }

  if (open) {
    return (
      <>
        {threadPanel(true)}
        {overlays}
      </>
    );
  }

  return (
    <>
      <div style={{ padding: "16px 16px 28px", display: "flex", flexDirection: "column", gap: 10, animation: "wgIn .28s ease both" }}>
        {listBody}
      </div>
      {overlays}
    </>
  );
}

/**
 * A small sheet to rename a conversation to whatever the advisor wants. Empty
 * (or "Reset") clears it back to the client's own name.
 */
function RenameConversation({ initial, fallback, onSave, onClose }: { initial: string; fallback: string; onSave: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(initial);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 41, background: "rgba(15,20,25,.4)", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: CREAM, borderRadius: "20px 20px 0 0", padding: "16px 16px calc(16px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 12, animation: "wgIn .2s ease both" }}>
        <span style={{ font: "600 16px/1 Inter,sans-serif", color: INK }}>Rename conversation</span>
        <input
          autoFocus
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onSave(v); } }}
          placeholder={fallback}
          aria-label="Conversation name"
          maxLength={60}
          style={{ width: "100%", border: "1px solid rgba(21,32,74,.16)", borderRadius: 10, padding: "12px 13px", fontFamily: "Inter,sans-serif", fontSize: 16, color: INK, outline: "none", background: "#fff" }}
        />
        <span style={{ fontSize: 12, color: FAINT, lineHeight: 1.4 }}>Only you see this name. Your client always sees the chat as your name.</span>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => onSave("")} className="wg-warm" style={{ flex: "none", border: "1px solid rgba(21,32,74,.16)", background: "#fff", cursor: "pointer", borderRadius: 12, minHeight: 46, padding: "0 16px", fontSize: 13.5, fontWeight: 600, color: "#57534e" }}>Reset</button>
          <button onClick={() => onSave(v)} className="wg-press" style={{ flex: 1, border: 0, cursor: "pointer", background: GOLD, color: ON_GOLD, borderRadius: 12, minHeight: 46, fontSize: 14.5, fontWeight: 700 }}>Save</button>
        </div>
      </div>
    </div>
  );
}

/**
 * A 44-pixel hit area on a control that has to look like inline text.
 *
 * An outside audit measured the small controls in here — the document-sharing
 * toggle, the day-note action, "Full day →", the chat's Cancel — as inline
 * underlined buttons with no padding and 11.5 to 12.5 pixel text. On a phone
 * those are roughly fifteen pixels tall. They are also some of the ones a
 * traveler uses most, and one of them decides whether a document is visible
 * to a client.
 *
 * Making them physically bigger was the wrong answer: they sit inline beside a
 * heading or in a row of running text, and a 44px button there pushes the line
 * apart. So the padding grows and an equal negative margin takes the space
 * back — the control looks exactly as it did and the finger has 44 pixels to
 * land on. That is the standard trick and it is worth naming once rather than
 * writing out at six call sites.
 *
 * Where a control is already a block with its own padding, give it minHeight
 * instead; this is only for the ones pretending to be text.
 */
const TAP_INLINE = { padding: "13px 8px", margin: "-13px -8px" } as const;
/** A round 44px icon link on a wallet row (Call, Directions): the icon says what it is; the aria-label and title say it in words. */
const WALLET_ROW_ICON = { display: "inline-flex", alignItems: "center", justifyContent: "center", width: 44, height: 44, borderRadius: 22, border: "1px solid rgba(21,32,74,.16)", background: "#ffffff", color: "#1F2E5C" } as const;

export const COMPANION_CSS = `
@keyframes wgIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes wgPulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
.wg-app-root { min-height: 100dvh; background: #1F2E5C; color: #15204A; }
/* The app's own scroll region owns its overscroll: a pull past the top or
 * bottom stays inside it and never chains to the document, so the fixed header
 * and tab bar do not bounce. */
/* Very narrow phones (320px): the longest tab label ("Mensajes") gets room around it inside its pill. */
@media (max-width: 359px) { .wg-tab { padding-inline: 7px !important; } .wg-tab-label { font-size: 11px !important; } }
.wg-scroll { min-height: 0; overscroll-behavior: contain; }
.wg-scroll::-webkit-scrollbar, .wg-toolbar::-webkit-scrollbar { display: none; }
/* The per-message "⋯": nothing to see on a phone, where holding the bubble
 * opens the same actions — that is how WhatsApp and Signal read. On a hover
 * device (a desktop mouse) there is no press-and-hold, so it fades in on hover
 * of its own message row and on keyboard focus. */
.wg-msgdots { opacity: 0; transition: opacity .14s ease; }
@media (hover: none) { .wg-msgdots { display: none; } }
@media (hover: hover) {
  .wg-msgrow:hover .wg-msgdots { opacity: .4; }
  .wg-msgdots:focus-visible { opacity: .7; }
}
/* No blue focus box on the message field — some Android WebViews draw one over
 * a focused textarea regardless of inline styles, which read as a sloppy square
 * around the composer. Kill the outline, the tap highlight and any focus ring. */
.wg-phone textarea, .wg-phone input, .wg-phone button { -webkit-tap-highlight-color: transparent; }
.wg-phone textarea:focus, .wg-phone textarea:focus-visible, .wg-phone input:focus, .wg-phone input:focus-visible { outline: none; box-shadow: none; }
.wg-press:hover { filter: brightness(.95); }
.wg-fade:hover { opacity: .72; }
.wg-warm:hover { background: #FAF8F3; }
.wg-link:hover { color: #1F5C3C; }
.wg-navy:hover { background: rgba(31,46,92,.12); }

/* Phone: full screen on a phone, a device in a frame on a desktop. */
.wg-phone { height: 100dvh; width: 100%; }
.wg-stage { display: flex; justify-content: center; min-width: 0; max-width: 100%; }
.wg-frame { width: 100%; min-width: 0; max-width: 100%; }
.wg-sample-app .wg-app-root { min-height: 0; }
.wg-sample-app .wg-phone { height: min(48rem, 80svh); }
.wg-sample-app .wg-frame { height: auto; border-radius: 1rem; box-shadow: none; }
.wg-chrome { display: none; }
.wg-hint { display: none; }

/* Installed to the home screen: only the app, never the showcase chrome. */
@media (display-mode: standalone) {
  .wg-chrome, .wg-hint { display: none !important; }
}

@media (min-width: 900px) {
  .wg-app-root { padding: 36px 24px 56px; display: flex; flex-direction: column; align-items: center; gap: 26px; }
  .wg-chrome { display: block; width: 100%; max-width: 920px; }
  .wg-chrome-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 20px; }
  .wg-chrome-intro { max-width: 520px; display: flex; flex-direction: column; gap: 8px; }
  .wg-toolbar-group { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
  .wg-toolbar-label { font: 600 10.5px/1 Inter, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #9fb0bd; }
  .wg-toolbar { display: flex; gap: 6px; padding: 5px; background: var(--color-surface-muted); border-radius: 14px; }
  .wg-frame { width: 402px; height: 812px; border-radius: 44px; overflow: hidden; box-shadow: 0 40px 80px rgba(0,0,0,0.28), 0 0 0 10px #15204A, 0 0 0 11px rgba(255,255,255,.06); }
  .wg-phone { height: 812px; }
  .wg-hint { display: block; max-width: 620px; margin: 0; text-align: center; font-size: 13px; line-height: 1.6; color: #cdd6dd; text-wrap: pretty; }

  /* A real, opened trip on a computer: not a phone posed in a device frame on
   * navy, but a proper web page — a clean, full-height app panel centered on a
   * soft neutral ground. It uses the height of the screen and reads as software
   * you sit down to, not a picture of a phone. The phone-width column is kept
   * (the client screens are laid out for it) but framed as a web app card. */
  .wg-app-root[data-mode="web"] { padding: 24px; background: #FAF8F3; justify-content: center; }
  .wg-app-root[data-mode="web"] .wg-frame { width: min(460px, 100%); height: min(880px, calc(100dvh - 48px)); border-radius: 24px; box-shadow: 0 14px 44px rgba(16,32,48,.16), 0 0 0 1px rgba(21,32,74,.08); }
  .wg-app-root[data-mode="web"] .wg-phone { height: min(880px, calc(100dvh - 48px)); }
}
`;



/** "Canceled" on a flight the organizer marked canceled, in the page language. Text, never color alone. */
function CanceledBadge({ show, lang }: { show?: boolean; lang: CallLang }) {
  if (!show) return null;
  return (
    <span data-flight-cancelled="true" lang={lang === "he" ? "he" : lang} dir="auto" style={{ display: "inline-block", alignSelf: "flex-start", marginTop: 2, padding: "2px 8px", borderRadius: 999, border: "1px solid #9B2C2C", color: "#9B2C2C", background: "#FFF5F5", fontSize: 12, fontWeight: 700, lineHeight: 1.4 }}>{lang === "he" ? "בוטלה" : lang === "es" ? "Cancelado" : "Canceled"}</span>
  );
}
