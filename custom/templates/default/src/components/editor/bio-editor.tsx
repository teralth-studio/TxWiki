import DOMPurify from "dompurify";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Baseline, Bold, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, MoreHorizontal, Redo2, Table2, Underline, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/prefs";
import { RasterPreviewCanvas } from "@/components/common/raster-preview-canvas";
import { biographyImageUrl, profileImageTypes, useRasterPreview } from "@/lib/profile-images";
import { uploadBiographyImage } from "@wiki-client/endpoints";
import { Spinner, TextField } from "@/components/common/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const SWATCHES = ["--foreground", "--danger", "--warning", "--success", "--info", "--link"];
const BG_SWATCHES = ["--syn-mark", "--danger-soft", "--success-soft", "--info-soft", "--tint", "--background"];
const IMAGE_TYPES = new Set(profileImageTypes.split(","));
const MAX_IMAGE_BYTES = 1024 * 1024;

function TB({ label, onClick, pressed, disabled, children, className }: { label: string; onClick?: () => void; pressed?: boolean; disabled?: boolean | undefined; children: ReactNode; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4", pressed && "bg-tint text-link", className)}>
      {children}
    </button>
  );
}
const Sep = ({ className }: { className?: string }) => <span aria-hidden className={cn("mx-1 h-5 w-px shrink-0 bg-border", className)} />;

/** Compact rich-text editor for the profile biography (TinyMCE stand-in for the prototype). */
export function BioEditor({ initial, onChange, disabled, loading }: { initial: string; onChange?: (html: string) => void; disabled?: boolean; loading?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const [marks, setMarks] = useState({ bold: false, italic: false, underline: false });
  const [dialog, setDialog] = useState<"link" | "image" | null>(null);
  const [url, setUrl] = useState("https://");
  const [alt, setAlt] = useState("");
  const [fileErr, setFileErr] = useState<string | undefined>();
  const [uploading, setUploading] = useState(false);
  const [imageFile, setImageFile] = useState<File>();
  const previewError = useCallback(() => setFileErr("No se pudo leer la imagen. Elige otro archivo."), []);
  const img = useRasterPreview(imageFile, MAX_IMAGE_BYTES, previewError);

  useEffect(() => {
    if (ref.current && !loading) ref.current.innerHTML = DOMPurify.sanitize(initial);
    // initial content is set once per mount / load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);
  useEffect(() => {
    const onSel = () => {
      if (!ref.current?.contains(document.getSelection()?.anchorNode ?? null)) return;
      setMarks({ bold: document.queryCommandState("bold"), italic: document.queryCommandState("italic"), underline: document.queryCommandState("underline") });
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, []);

  const emit = () => onChange?.(DOMPurify.sanitize(ref.current?.innerHTML ?? ""));
  const exec = (cmd: string, value?: string) => {
    ref.current?.focus();
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand(cmd, false, value);
    emit();
  };
  const color = (cmd: string, token: string) => exec(cmd, getComputedStyle(document.documentElement).getPropertyValue(token).trim());
  const saveSel = () => {
    const s = document.getSelection();
    range.current = s && s.rangeCount && ref.current?.contains(s.anchorNode) ? s.getRangeAt(0) : null;
  };
  const restoreSel = () => {
    ref.current?.focus();
    const s = document.getSelection();
    if (range.current && s) {
      s.removeAllRanges();
      s.addRange(range.current);
    }
  };
  const openDialog = (d: "link" | "image") => {
    saveSel();
    setFileErr(undefined);
    setImageFile(undefined);
    setAlt("");
    setUrl("https://");
    setDialog(d);
  };
  const insertTable = () => exec("insertHTML", "<table><tbody><tr><th>Columna 1</th><th>Columna 2</th></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table><p></p>");
  const insertImage = (src: string, alternative: string) => {
    restoreSel();
    const editor = ref.current;
    const selection = document.getSelection();
    if (!editor || !selection?.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return;
    const image = document.createElement("img");
    image.src = src;
    image.alt = alternative;
    image.style.maxWidth = "100%";
    const selectedRange = selection.getRangeAt(0);
    selectedRange.deleteContents();
    selectedRange.insertNode(image);
    selectedRange.setStartAfter(image);
    selectedRange.collapse(true);
    selection.removeAllRanges();
    selection.addRange(selectedRange);
    emit();
  };
  const onFile = (file: File | undefined) => {
    if (!file) return;
    setFileErr(undefined);
    setImageFile(undefined);
    if (!IMAGE_TYPES.has(file.type) || file.size === 0) return setFileErr("Elige una imagen JPEG, PNG o WebP.");
    if (file.size > MAX_IMAGE_BYTES) return setFileErr("La imagen supera el límite de 1 MB. Elige un archivo más pequeño.");
    setImageFile(file);
  };
  const uploadImage = async () => {
    if (!imageFile || img?.status === "error" || uploading) return;
    setUploading(true);
    setFileErr(undefined);
    try {
      const body = new FormData();
      body.set("image", imageFile);
      const result = await uploadBiographyImage<{ url?: string }>({body});
      const src = biographyImageUrl(result.url);
      if (!src) throw new Error(t("No se pudo cargar la imagen."));
      setDialog(null);
      setImageFile(undefined);
      window.setTimeout(() => insertImage(src, alt), 50);
    } catch (error) {
      setFileErr(error instanceof Error ? error.message : "No se pudo cargar la imagen.");
    } finally {
      setUploading(false);
    }
  };
  const off = disabled || loading;
  const secondary = [
    { label: "Insertar imagen", icon: <ImagePlus />, run: () => openDialog("image") },
    { label: "Insertar tabla", icon: <Table2 />, run: insertTable },
    { label: "Lista con viñetas", icon: <List />, run: () => exec("insertUnorderedList") },
    { label: "Lista numerada", icon: <ListOrdered />, run: () => exec("insertOrderedList") },
  ];

  return (
    <div className={cn("@container rounded-md border bg-card focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25", disabled && "opacity-70")}>
      <div role="toolbar" aria-label={t("Formato de la biografía")} className="flex items-center border-b bg-muted/50 px-1.5 py-1">
        <TB label={t("Deshacer")} onClick={() => exec("undo")} disabled={off}><Undo2 /></TB>
        <TB label={t("Rehacer")} onClick={() => exec("redo")} disabled={off}><Redo2 /></TB>
        <Sep />
        <TB label={t("Negrita")} pressed={marks.bold} onClick={() => exec("bold")} disabled={off}><Bold /></TB>
        <TB label={t("Cursiva")} pressed={marks.italic} onClick={() => exec("italic")} disabled={off}><Italic /></TB>
        <TB label={t("Subrayado")} pressed={marks.underline} onClick={() => exec("underline")} disabled={off}><Underline /></TB>
        <Sep />
        {([["Color del texto", "foreColor", SWATCHES, <Baseline key="a" />], ["Color de fondo", "hiliteColor", BG_SWATCHES, <Highlighter key="b" />]] as const).map(([label, cmd, list, icon]) => (
          <Popover key={cmd}>
            <PopoverTrigger asChild><button type="button" aria-label={t(label)} title={t(label)} disabled={off} onMouseDown={saveSel} className="inline-flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4">{icon}</button></PopoverTrigger>
            <PopoverContent className="w-auto p-2" onCloseAutoFocus={(e) => e.preventDefault()}>
              <p className="tx-label mb-1.5">{t(label)}</p>
              <div className="flex gap-1.5">
                {list.map((tok) => <button key={tok} type="button" aria-label={`${t(label)} ${tok.replace("--", "")}`} onClick={() => { restoreSel(); color(cmd, tok); }} className="size-6 rounded border border-border-strong" style={{ backgroundColor: `var(${tok})` }} />)}
              </div>
            </PopoverContent>
          </Popover>
        ))}
        <TB label={t("Insertar enlace")} onClick={() => openDialog("link")} disabled={off}><Link2 /></TB>
        <Sep className="hidden @md:block" />
        {secondary.map((s) => <TB key={s.label} label={t(s.label)} onClick={s.run} disabled={off} className="hidden @md:inline-flex">{s.icon}</TB>)}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><button type="button" aria-label={t("Más opciones")} disabled={off} onMouseDown={saveSel} className="ml-auto inline-flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40 @md:hidden"><MoreHorizontal className="size-4" aria-hidden /></button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {secondary.map((s) => <DropdownMenuItem key={s.label} onSelect={() => { restoreSel(); s.run(); }}>{s.icon}{t(s.label)}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {loading ? (
        <div role="status" aria-label={t("Cargando editor")} className="space-y-2.5 p-4"><div className="tx-skel h-4 w-11/12" /><div className="tx-skel h-4 w-4/5" /><div className="tx-skel h-4 w-2/5" /></div>
      ) : (
        <div ref={ref} role="textbox" aria-multiline="true" aria-label={t("Biografía")} aria-disabled={disabled} contentEditable={!disabled} suppressContentEditableWarning onInput={emit}
          className="tx-prose tx-scroll-x min-h-36 px-4 py-3 text-[0.94rem] outline-hidden empty:before:text-muted-foreground empty:before:content-[attr(data-placeholder)]" data-placeholder={t("Cuenta algo sobre ti…")} />
      )}

      <Dialog open={dialog === "link"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{t("Insertar enlace")}</DialogTitle><DialogDescription>{t("El enlace se aplica al texto seleccionado.")}</DialogDescription></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); setDialog(null); window.setTimeout(() => { restoreSel(); exec("createLink", url); }, 50); }}>
            <TextField label="URL" value={url} onChange={(e) => setUrl(e.target.value)} type="url" autoFocus />
            <DialogFooter className="mt-5 gap-2 sm:space-x-0"><Button type="button" size="sm" variant="outline" onClick={() => setDialog(null)}>{t("Cancelar")}</Button><Button type="submit" size="sm" disabled={url.length < 9}>{t("Insertar")}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === "image"} onOpenChange={(o) => !o && !uploading && setDialog(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{t("Insertar imagen")}</DialogTitle><DialogDescription>{t("PNG, JPG o WebP de hasta 1 MB.")}</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <label className={cn("flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground hover:border-border-strong", fileErr && "border-danger")}>
              {uploading ? <><Spinner />{t("Subiendo…")}</> : img && "bitmap" in img ? <RasterPreviewCanvas bitmap={img.bitmap} alt={t("Vista previa de la imagen")} className="max-h-28 rounded" /> : <><ImagePlus className="size-5" aria-hidden />{t("Elegir un archivo")}</>}
              <input type="file" accept={profileImageTypes} disabled={uploading} className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            {fileErr ? <p role="alert" className="flex items-start gap-1.5 text-xs text-danger"><AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />{t(fileErr)}</p> : null}
            <TextField label={t("Texto alternativo")} value={alt} onChange={(e) => setAlt(e.target.value)} hint={t("Describe la imagen para quien no pueda verla.")} />
          </div>
          <DialogFooter className="mt-2 gap-2 sm:space-x-0">
            <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => setDialog(null)}>{t("Cancelar")}</Button>
            <Button type="button" size="sm" disabled={!imageFile || img?.status === "error" || uploading} onClick={() => void uploadImage()}>{t("Insertar")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
