"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { authJsonHeaders } from "@/lib/supabase-client";
import { AISOD_MODELS, imageModelLabel, type GeneratedImagePayload, type ModelId } from "@/lib/types";
import { ArrowUpIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, CloseIcon, CopyIcon,
  DownloadIcon, MicIcon, PlusIcon, ShareIcon, SparklesIcon } from "./Icons";
import { DictationBar } from "./DictationBar";
import { canvasBlob, downloadImage, loadImage, paint, renderImage, type Change, type Point, type Stroke } from "./image-canvas";
import styles from "./ImageViewer.module.css";

const paths = {
  image: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 17l6-6 5 5 3-3 4 4M15 9h.1M7 2h10",
  pen: "M13 18l7-7m-2-7a2.1 2.1 0 1 1 3 3L10 18l-4 1 1-4L18 4ZM3 4c6 0-5 8 2 8M3 22h15",
  comment: "M20 11V8a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v6a4 4 0 0 0 4 4h1v4l4-4M7 9h8M7 13h4M16 16h6m-3-3v6",
  background: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 16l6-6 5 5 3-3 4 4M6 3 3 6M12 3 3 12M18 3l-7 7M21 6l-7 7",
  erase: "m3 13 10-10a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L11 21H8l-5-5a2 2 0 0 1 0-3Zm5-5 8 8M10 21h11",
  resize: "M3 15V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M3 12h9v9H3zM14 10l4-4m-4 0h4v4",
  expand: "M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4",
  shrink: "M4 8h4V4m8 0v4h4M4 16h4v4m8 0v-4h4",
  undo: "M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2",
  redo: "m15 5 6 6-6 6m6-6H10a6 6 0 0 0-6 6v2",
};
function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={paths[name]} /></svg>;
}

const tools = [["pen", "Markup"], ["comment", "Comment"], ["background", "Remove BG"], ["erase", "Erase"], ["resize", "Resize"]] as const;
type Tool = (typeof tools)[number][0];
type Menu = "info" | "zoom" | "model" | "share" | "discard";
interface Props {
  image: GeneratedImagePayload;
  threadTitle: string;
  modelId: ModelId;
  speechLang: string;
  focusPrompt?: boolean;
  busy: boolean;
  onClose: () => void;
  onOpenChat?: () => void;
  onSelect: (index: number) => void;
  onUpscale: (source: string) => void;
  onSave: (dataUrl: string) => void;
  onEdit: (prompt: string, source: string, modelId: ModelId) => void;
}

export function ImageViewer({ image, modelId, threadTitle, speechLang, focusPrompt, busy, onClose,
  onOpenChat, onSelect, onUpscale, onSave, onEdit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const commentInput = useRef<HTMLInputElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const stroke = useRef<Stroke | null>(null);
  const drag = useRef<Point | null>(null);
  const request = useRef<AbortController | null>(null);
  const [original, setOriginal] = useState<HTMLImageElement>();
  const [history, setHistory] = useState<Change[]>([]);
  const [cursor, setCursor] = useState(0);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [immersive, setImmersive] = useState(false);
  const [color, setColor] = useState("#0066ff");
  const [brush, setBrush] = useState(6);
  const [point, setPoint] = useState<Point>();
  const [comment, setComment] = useState("");
  const [width, setWidth] = useState("");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(modelId);
  const [dictating, setDictating] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const src = image.dataUrl!;
  const variants = (image.variants ?? []).flatMap((v, i) => v.dataUrl ? [i] : []);
  const selected = variants.indexOf(image.selected ?? 0);
  const modified = cursor > 0;
  const ready = !!original && !processing;
  const size = Number(width);
  const height = Math.round(size * dimensions.height / dimensions.width) || 0;
  const validSize = Number.isInteger(size) && size > 0 && height > 0 && Math.max(size, height) <= 8192 && size * height <= 16777216;
  const canNavigate = variants.length > 1 && !modified && !processing && !prompt && !tool;

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (focusPrompt) input.current?.focus();
    else element.focus({ preventScroll: true });
    return () => {
      request.current?.abort();
      element.close();
    };
  }, [focusPrompt]);

  useEffect(() => {
    let current = true;
    loadImage(src).then((img) => {
      if (current) setOriginal(img);
    }).catch(() => {
      if (current) setError("Couldn’t open this image. Refresh the chat and try again.");
    });
    return () => { current = false; };
  }, [src]);

  useLayoutEffect(() => {
    if (!original || !canvas.current) return;
    const size = renderImage(canvas.current, original, history.slice(0, cursor));
    setDimensions(size);
  }, [original, cursor, history]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 2600);
    return () => clearTimeout(timer);
  }, [message]);

  function fit(level = 1) {
    setZoom(level);
    setPan({ x: 0, y: 0 });
    setMenu(null);
  }

  function commit(change: Change) {
    setHistory([...history.slice(0, cursor), change]);
    setCursor(cursor + 1);
    setError("");
    if (change.type !== "pen" && change.type !== "erase") {
      setTool(null);
      setPoint(undefined);
      setComment("");
      fit();
    }
  }

  function toggleMenu(next: Menu) {
    setMenu(menu === next ? null : next);
    setError("");
  }

  function close() {
    if (menu) setMenu(null);
    else if (dictating) setDictating(false);
    else if (immersive) setImmersive(false);
    else if (tool && !processing) { setTool(null); setPoint(undefined); }
    else if (modified || processing || prompt.trim()) setMenu("discard");
    else onClose();
  }

  function changeVariant(direction: number) {
    if (canNavigate) onSelect(variants[(selected + direction + variants.length) % variants.length]);
  }

  function position(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }

  function startPointer(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!ready || !event.isPrimary || event.button !== 0 || menu) return;
    const pt = position(event);
    if (tool === "comment") {
      setPoint(pt);
      requestAnimationFrame(() => commentInput.current?.focus());
      return;
    }
    if (tool === "pen" || tool === "erase") {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic event */ }
      stroke.current = { type: tool, color, width: brush / event.currentTarget.getBoundingClientRect().width, points: [pt] };
      paint(event.currentTarget.getContext("2d")!, stroke.current);
    } else if (zoom > 1) {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic event */ }
      drag.current = { x: event.clientX - pan.x, y: event.clientY - pan.y };
    }
  }

  function movePointer(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary) return;
    if (stroke.current) {
      const line = stroke.current;
      line.points.push(position(event));
      paint(event.currentTarget.getContext("2d")!, line, line.points.length - 2);
    } else if (drag.current && stage.current) {
      const box = event.currentTarget.getBoundingClientRect();
      const clamp = (v: number, extra: number) => Math.sign(v) * Math.min(Math.abs(v), Math.max(0, extra / 2));
      setPan({
        x: clamp(event.clientX - drag.current.x, box.width - stage.current.clientWidth),
        y: clamp(event.clientY - drag.current.y, box.height - stage.current.clientHeight),
      });
    }
  }

  function stopPointer() {
    if (stroke.current) {
      const finished = stroke.current;
      stroke.current = null;
      commit(finished);
    }
    drag.current = null;
  }

  async function replace(blob: Blob) {
    const url = URL.createObjectURL(blob);
    try {
      commit({ type: "replace", image: await loadImage(url) });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function removeBackground() {
    if (!canvas.current || !ready || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setProcessing(true);
    setError("");
    try {
      const body = await canvasBlob(canvas.current);
      if (body.size > 4 * 1024 * 1024) throw new Error("Resize the image to under 4 MB first.");
      const res = await fetch("/api/remove-background", {
        method: "POST", headers: { ...await authJsonHeaders(), "Content-Type": body.type },
        body, signal: controller.signal,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Background removal failed. Please try again.");
      }
      await replace(await res.blob());
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Background removal failed.");
    } finally {
      request.current = null;
      setProcessing(false);
    }
  }

  function exportSource() {
    return modified ? canvas.current!.toDataURL("image/png") : src;
  }

  async function copyOrShare(share: boolean) {
    setMenu(null);
    try {
      const data = canvasBlob(canvas.current!);
      if (share) {
        const file = new File([await data], "aisod-image.png", { type: "image/png" });
        if (!navigator.canShare?.({ files: [file] })) {
          setMenu("share");
          return;
        }
        await navigator.share({ files: [file] });
      } else {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": data })]);
        setMessage("Image copied");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(share ? "Sharing unavailable. Download the image to share it." : "Couldn’t copy the image. Download it instead.");
    }
  }

  function submit(text = prompt) {
    if (!text.trim() || !ready || busy) return;
    onEdit(text.trim(), exportSource(), model);
    onClose();
  }

  function download() {
    setMenu(null);
    void downloadImage(exportSource()).catch(() => setError("Download failed. Please try again."));
  }

  function activate(next: Tool) {
    setMenu(null);
    setError("");
    setTool(next);
    setPoint(undefined);
    if (next === "resize") setWidth(String(dimensions.width));
    if (next === "erase" && brush < 14) setBrush(26);
    if (next === "pen" && brush > 14) setBrush(6);
  }

  const modelName = model === "aisod-3a" ? "Aisod 3A" : "3A Abliterated";
  const shortModelName = model === "aisod-3a" ? "3A" : "3A Abl";
  const canSend = !!prompt.trim() && ready && !busy;
  const info = [imageModelLabel(image.model, image.mode), dimensions.width ? `${dimensions.width} × ${dimensions.height}` : "",
    image.style, image.durationMs ? `${(image.durationMs / 1000).toFixed(1)}s` : ""].filter(Boolean).join(" · ");

  return createPortal(
    <dialog
      ref={dialog} tabIndex={-1} className={styles.viewer} aria-label="Image viewer"
      data-immersive={immersive} onCancel={(event) => { event.preventDefault(); close(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
        const key = event.key.toLowerCase();
        if ((event.ctrlKey || event.metaKey) && (key === "z" || key === "y") && !processing) {
          event.preventDefault();
          const delta = key === "y" || event.shiftKey ? 1 : -1;
          setCursor(Math.max(0, Math.min(history.length, cursor + delta)));
        }
        if (!menu && event.key === "ArrowRight") changeVariant(1);
        if (!menu && event.key === "ArrowLeft") changeVariant(-1);
      }}
    >
      {menu && <button className={styles.dismiss} aria-label="Dismiss menu" onClick={() => setMenu(null)} />}
      <header className={styles.header}>
        {!immersive && <button className={styles.pill} aria-label="Image details" aria-expanded={menu === "info"} onClick={() => toggleMenu("info")}>
          <Icon name="image" /><span className={styles.imageLabel}>Image</span><ChevronDownIcon size={13} />
        </button>}
        {menu === "info" && (
          <section className={styles.info}>
            <strong>{threadTitle}</strong><p>{info}</p>
            <p className={styles.caption}>{image.prompt}</p>
            <button onClick={async () => {
              setMenu(null);
              try { await navigator.clipboard.writeText(image.prompt); setMessage("Prompt copied"); }
              catch { setError("Can’t access the clipboard."); }
            }}><CopyIcon />Copy prompt</button>
            {image.mode !== "upscale" && <button disabled={busy || !ready} onClick={() => { onUpscale(exportSource()); onClose(); }}><SparklesIcon />Upscale 2×</button>}
            {onOpenChat && <button onClick={() => { onOpenChat(); onClose(); }}>Open in chat<ChevronRightIcon /></button>}
          </section>
        )}
        <div className={styles.actions}>
          {!immersive && <>
            <div className={styles.anchor}>
              <button className={styles.pill} aria-label="Zoom" aria-expanded={menu === "zoom"} onClick={() => toggleMenu("zoom")}>
                {zoom === 1 ? "Fit" : zoom * 100 + "%"}<ChevronDownIcon size={13} />
              </button>
              {menu === "zoom" && <div className={styles.popup}>
                {[1, 1.5, 2, 3].map((level) => <button key={level} onClick={() => fit(level)}>
                  {level === 1 ? "Fit" : level * 100 + "%"}{zoom === level && <CheckIcon />}
                </button>)}
              </div>}
            </div>
            <button className={styles.circle} title="Download image" aria-label="Download image" disabled={!ready} onClick={download}><DownloadIcon size={18} /></button>
            <div className={styles.anchor}>
              <button className={styles.pill} aria-label="Share image" aria-expanded={menu === "share"} disabled={!ready} onClick={() => {
                if (menu === "share") { setMenu(null); return; }
                if (typeof navigator.canShare === "function") void copyOrShare(true);
                else toggleMenu("share");
              }}>
                <ShareIcon size={18} /><span className={styles.shareLabel}>Share</span>
              </button>
              {menu === "share" && <div className={styles.popup}>
                <button onClick={() => void copyOrShare(false)}><CopyIcon />Copy image</button>
                <button onClick={download}><DownloadIcon />Download</button>
              </div>}
            </div>
          </>}
          <button className={styles.circle} title={immersive ? "Show controls" : "Expand image"} aria-label={immersive ? "Show controls" : "Expand image"}
            onClick={() => { setImmersive(!immersive); fit(); setTool(null); }}>
            <Icon name={immersive ? "shrink" : "expand"} />
          </button>
          <button className={styles.circle} title="Close" aria-label="Close image viewer" onClick={() => {
            if (modified || processing || prompt.trim()) setMenu("discard");
            else onClose();
          }}><CloseIcon size={20} /></button>
        </div>
      </header>

      <div ref={stage} className={styles.stage} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        {canNavigate && !immersive && <>
          <button className={styles.prev} aria-label="Previous variation" onClick={() => changeVariant(-1)}><ChevronRightIcon size={21} /></button>
          <button className={styles.next} aria-label="Next variation" onClick={() => changeVariant(1)}><ChevronRightIcon size={21} /></button>
        </>}
        {!original && !error && <span className={styles.loading}>Opening image…</span>}
        <div className={styles.picture} style={{
          visibility: dimensions.width > 0 ? "visible" : "hidden",
          aspectRatio: dimensions.width > 0 && dimensions.height > 0 ? `${dimensions.width} / ${dimensions.height}` : undefined,
          width: dimensions.width > 0 && dimensions.height > 0 ? `min(100cqw, ${100 * dimensions.width / dimensions.height}cqh)` : 0,
          transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})`,
          cursor: tool === "pen" || tool === "erase" || tool === "comment" ? "crosshair" : zoom > 1 ? "grab" : "zoom-in",
        }}>
          <canvas ref={canvas} aria-label={image.prompt || "Image"} role="img" onPointerDown={startPointer}
            onPointerMove={movePointer} onPointerUp={stopPointer} onPointerCancel={stopPointer} onLostPointerCapture={stopPointer}
            onDoubleClick={() => { if (!tool) fit(zoom === 1 ? 2 : 1); }} />
          {point && tool === "comment" && <span className={styles.pin} style={{ left: point.x * 100 + "%", top: point.y * 100 + "%" }} />}
        </div>
      </div>

      {(message || error || processing) && <div className={styles.toast} role="status">
        {processing ? "Removing background…" : error || message}
      </div>}

      {!immersive && <footer className={styles.bottom}>
        {modified && <button className={styles.save} disabled={!ready} onClick={() => { onSave(exportSource()); onClose(); }}>
          <CheckIcon />Save copy
        </button>}
        {!processing && !dictating && <div className={styles.toolbar} role="group" aria-label="Edit image">
          {!tool && tools.map(([id, name]) =>
            <button key={id} disabled={!ready} onClick={() => activate(id)} title={name} aria-label={name}>
              <Icon name={id} /><span>{name}</span>
            </button>
          )}
          {(tool === "pen" || tool === "erase") && <>
            {tool === "pen" && <input aria-label="Ink color" type="color" value={color} onChange={(e) => setColor(e.target.value)} />}
            <Icon name={tool} />
            <input aria-label="Brush size" type="range" min={2} max={60} value={brush} onChange={(e) => setBrush(Number(e.target.value))} />
          </>}
          {tool === "comment" && <>
            <input ref={commentInput} aria-label="Comment" value={comment} maxLength={54} placeholder={point ? "Add comment" : "Tap a spot on the image"}
              onChange={(event) => setComment(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && point && comment.trim()) {
                  event.preventDefault();
                  commit({ type: "comment", point, text: comment.trim() });
                }
              }} />
            <button className={styles.primary} disabled={!comment.trim() || !point} onClick={() => point && commit({ type: "comment", point, text: comment.trim() })}>Add</button>
          </>}
          {tool === "resize" && <>
            <input type="number" aria-label="Width in pixels" value={width} min={1} max={8192} onChange={(event) => setWidth(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && validSize) {
                  event.preventDefault();
                  commit({ type: "resize", width: size, height });
                }
              }} />
            <span>× {height} px</span>
            <button className={styles.primary} disabled={!validSize} onClick={() => commit({ type: "resize", width: size, height })}>Apply</button>
          </>}
          {tool === "background" && <>
            <span>Uses 1 image</span><button className={styles.primary} disabled={busy} onClick={() => void removeBackground()}>Remove BG</button>
          </>}
          {history.length > 0 && (!tool || tool === "pen" || tool === "erase") && <>
            <button disabled={!cursor} aria-label="Undo" title="Undo" onClick={() => setCursor(cursor - 1)}><Icon name="undo" /></button>
            <button disabled={cursor >= history.length} aria-label="Redo" title="Redo" onClick={() => setCursor(cursor + 1)}><Icon name="redo" /></button>
          </>}
          {tool && <button aria-label="Finish tool" onClick={() => { setTool(null); setPoint(undefined); }}><CloseIcon /></button>}
        </div>}
        {dictating ? <div className={styles.recorder}><DictationBar lang={speechLang} onCancel={() => setDictating(false)}
          onDone={(text) => { setDictating(false); setPrompt([prompt, text].filter(Boolean).join(" ")); }}
          onSend={(text) => { setDictating(false); submit([prompt, text].filter(Boolean).join(" ")); }} /></div> :
          <form className={styles.composer} onSubmit={(event) => { event.preventDefault(); submit(); }}>
            <input type="file" accept="image/png,image/webp,image/jpeg" hidden ref={upload}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                event.target.value = "";
                try { await replace(file); } catch { setError("Couldn’t open that file. Try a PNG, JPEG or WebP."); }
              }} />
            <button type="button" className={styles.add} title="Open another image" disabled={!ready} aria-label="Open another image" onClick={() => upload.current?.click()}><PlusIcon size={20} /></button>
            <textarea placeholder="Describe edits" aria-label="Describe edits" ref={input} rows={1} value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && !event.shiftKey) {
                  event.preventDefault(); submit();
                }
              }} />
            <button className={styles.model} type="button" data-short={shortModelName} aria-label="Edit model" aria-expanded={menu === "model"} onClick={() => toggleMenu("model")}>
              <span>{modelName}</span><ChevronDownIcon size={13} />
            </button>
            {menu === "model" && <div className={styles.models}>
              {Object.values(AISOD_MODELS).map((option) => <button type="button" key={option.id} onClick={() => { setModel(option.id); setMenu(null); }}>
                {option.name}{model === option.id && <CheckIcon />}
              </button>)}
            </div>}
            <button type="button" className={styles.mic} disabled={!ready || busy} aria-label="Dictate edits" onClick={() => setDictating(true)}><MicIcon size={18} /></button>
            <button type="submit" className={styles.send} disabled={!canSend} aria-label="Send edits" title="Send edits"><ArrowUpIcon size={19} /></button>
          </form>}
      </footer>}

      {menu === "discard" && <section className={styles.confirm} role="alertdialog" aria-label="Discard changes?">
        <strong>Discard changes?</strong><p>Your original image will stay in the chat.</p>
        <div><button onClick={() => setMenu(null)}>Keep editing</button><button onClick={onClose}>Discard</button></div>
      </section>}
    </dialog>, document.body);
}
