import { useEffect, useMemo } from "react";
import { ImagePlus, X } from "lucide-react";
import { IMAGE_TYPES, imageProblem } from "@/features/projects/api";

// Choose a picture with a preview. current: the picture already saved, if any
export function ImagePicker({
  file,
  current,
  onChange,
  onError,
}: {
  file: File | null;
  current?: string | null;
  onChange: (file: File | null) => void;
  onError: (message: string) => void;
}) {
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview]
  );
  const shown = preview ?? current;

  return (
    <div className="flex items-center gap-4">
      <label className="relative flex aspect-[16/9] w-40 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-border bg-muted text-muted-foreground hover:border-primary/50">
        {shown ? (
          <img src={shown} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImagePlus className="h-6 w-6" />
        )}
        <input
          type="file"
          accept={IMAGE_TYPES.join(",")}
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const problem = imageProblem(f);
            if (problem) onError(problem);
            else onChange(f);
          }}
        />
      </label>
      <div className="space-y-1 text-xs text-muted-foreground">
        <p>JPEG, PNG or WebP, up to 5 MB.</p>
        {file && (
          <button
            type="button"
            className="inline-flex items-center gap-1 hover:text-foreground"
            onClick={() => onChange(null)}
          >
            <X className="h-3.5 w-3.5" /> Don't use this picture
          </button>
        )}
      </div>
    </div>
  );
}
