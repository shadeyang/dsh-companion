import { create } from 'zustand';
import { onSpeakerChange } from '@/components/ui/speaker-picker';
import { showBubbleToast } from '@/components/ui/bubble-toast';

export type Reply = { uid: string; id: string; at: number; text: string };
type ImageDraft = { url?: string; busy?: boolean; text: string; error?: string };
type Draft = { question: string; image?: ImageDraft; reply?: Reply };
export const useDraft = create<Draft>(() => ({ question: '' }));
export const content = ({ question, image }: Draft) =>
  image ? [question.trim(), image.text.trim()].filter(Boolean).join('\n\n') : question;
export const canSend = (d: Draft) => !d.image?.busy && !!content(d).trim();

export function removeImage() {
  const url = useDraft.getState().image?.url;
  if (url) URL.revokeObjectURL(url);
  useDraft.setState({ image: undefined });
}
export function clearDraft() {
  removeImage();
  useDraft.setState({ question: '', reply: undefined });
}
onSpeakerChange((next, previous) => {
  if (
    next.choice !== previous.choice ||
    (next.choice === 'auto' && next.lastVoice !== previous.lastVoice)
  )
    clearDraft();
});

export async function prepareImage(file?: File) {
  if (useDraft.getState().image) {
    showBubbleToast('每轮只能使用一张图片，请先移除当前图片', 'warning');
    return;
  }
  if (file && (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 16 * 1024 * 1024)) {
    showBubbleToast('请选择一张不超过 16 MB 的静态 PNG 或 JPEG', 'warning');
    return;
  }
  let image: ImageDraft = { text: '', busy: true };
  const active = () => useDraft.getState().image === image;
  useDraft.setState({ image });
  try {
    const result = file
      ? { bytes: new Uint8Array(await file.arrayBuffer()) }
      : await window.electron.ipcRenderer.invoke('local-vision', null);
    if (!active()) return;
    if (!result.bytes) {
      removeImage();
      showBubbleToast(result.error || '已取消框选', 'warning');
      return;
    }
    const bytes = new Uint8Array(result.bytes);
    const recognized = await window.electron.ipcRenderer.invoke('local-vision', bytes);
    if (!active()) return;
    const text = recognized.text || '';
    // Preview only after ImageIO has checked the format, frame count and dimensions.
    const url = recognized.error
      ? undefined
      : URL.createObjectURL(new Blob([bytes], { type: file?.type || 'image/png' }));
    useDraft.setState({
      image: {
        url,
        text,
        error: recognized.error || (!text ? '没有识别到文字，请手动输入或重新选择' : ''),
      },
    });
  } catch {
    if (active())
      useDraft.setState({ image: { text: '', error: '本机识别失败，请手动输入或重新选择' } });
  }
}

function accept(files: FileList) {
  if (files.length !== 1) showBubbleToast('每轮请选择一张图片', 'warning');
  else void prepareImage(files[0]);
}
export const imageHandlers = {
  onPaste(e: React.ClipboardEvent) {
    if (!e.clipboardData.files.length) return;
    e.preventDefault();
    accept(e.clipboardData.files);
  },
  onDragOver(e: React.DragEvent) {
    if (e.dataTransfer.types.includes('Files')) e.preventDefault();
  },
  onDrop(e: React.DragEvent) {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    accept(e.dataTransfer.files);
  },
};
