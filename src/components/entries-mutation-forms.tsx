"use client";

import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import type { Section } from "@/lib/constants";
import type { InAppMutationResponse } from "@/lib/mutation-response";
import { cn, sentenceCase } from "@/lib/utils";

type InlineMutationNotice = InAppMutationResponse["notice"];

type SectionFormProps = {
  section: Section;
  initialNotice?: InlineMutationNotice | null;
};

type TextEntryFormProps = SectionFormProps & {
  titlePlaceholder: string;
  contentPlaceholder: string;
  helperText: string;
};

type UploadEntryFormProps = SectionFormProps & {
  accept: string;
  maxUploadLabel: string;
};

function PendingState({
  message,
  className,
}: {
  message: string;
  className?: string;
}) {
  return (
    <div
      aria-live="polite"
      className={cn(
        "rounded-[1.2rem] border border-stone-300 bg-white px-4 py-3 text-sm text-stone-700",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <span className="size-2 animate-pulse rounded-full bg-[var(--accent)]" />
        <span>{message}</span>
      </div>
    </div>
  );
}

function useInAppMutation(input: {
  action: string;
  initialNotice?: InlineMutationNotice | null;
  resetOnSuccess?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<InlineMutationNotice | null>(
    input.initialNotice ?? null,
  );
  const refreshTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    setNotice(input.initialNotice ?? null);
  }, [input.initialNotice]);

  useEffect(() => {
    const timers = refreshTimers.current;

    return () => {
      for (const timer of timers) {
        clearTimeout(timer);
      }
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setNotice(null);

    try {
      const response = await fetch(input.action, {
        method: "POST",
        body: new FormData(form),
        headers: {
          accept: "application/json",
          "x-uclone-in-app-mutation": "1",
        },
      });
      const payload = (await response.json()) as InAppMutationResponse;

      setNotice(payload.notice);

      if (payload.ok && input.resetOnSuccess !== false) {
        form.reset();
      }

      router.refresh();

      if (
        payload.extraction?.status === "pending" ||
        payload.extraction?.status === "processing"
      ) {
        for (const delay of [1200, 2500, 5000, 9000]) {
          refreshTimers.current.push(
            setTimeout(() => {
              router.refresh();
            }, delay),
          );
        }
      }
    } catch {
      setNotice({
        message: "The app could not finish that save. Please try again.",
        kind: "error",
        context: "network",
        section: null,
      });
    } finally {
      setPending(false);
    }
  }

  return {
    pending,
    notice,
    submit,
  };
}

export function RawTextEntryForm({
  section,
  initialNotice,
  titlePlaceholder,
  contentPlaceholder,
  helperText,
}: TextEntryFormProps) {
  const mutation = useInAppMutation({
    action: "/app/entries/text",
    initialNotice,
  });

  return (
    <form
      action="/app/entries/text"
      method="post"
      onSubmit={mutation.submit}
      className="space-y-4 rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5"
    >
      <input type="hidden" name="section" value={section} />

      <div>
        <p className="font-semibold text-stone-900">Write or paste</p>
        <p className="mt-1 text-sm text-stone-600">{helperText}</p>
      </div>

      {mutation.notice ? (
        <InlineNotice
          kind={mutation.notice.kind}
          title="Entry update"
          message={mutation.notice.message}
          actionHref={mutation.notice.actionHref}
          actionLabel={mutation.notice.actionLabel}
        />
      ) : null}

      <label className="block space-y-2">
        <span className="text-sm text-stone-600">Title</span>
        <input
          name="title"
          required
          placeholder={titlePlaceholder}
          disabled={mutation.pending}
          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950 disabled:cursor-not-allowed disabled:opacity-60"
        />
      </label>

      <label className="block space-y-2">
        <span className="text-sm text-stone-600">Mode</span>
        <select
          name="inputMethod"
          defaultValue="write"
          disabled={mutation.pending}
          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value="write">Write</option>
          <option value="paste">Paste</option>
        </select>
      </label>

      <label className="block space-y-2">
        <span className="text-sm text-stone-600">Content</span>
        <textarea
          name="content"
          required
          rows={8}
          placeholder={contentPlaceholder}
          disabled={mutation.pending}
          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950 disabled:cursor-not-allowed disabled:opacity-60"
        />
      </label>

      <button
        type="submit"
        disabled={mutation.pending}
        aria-disabled={mutation.pending}
        className="rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-deep)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {mutation.pending ? "Saving and starting extraction..." : "Save raw entry"}
      </button>
      {mutation.pending ? (
        <PendingState message="Saving the raw entry, preserving source evidence, and starting extraction automatically." />
      ) : null}
    </form>
  );
}

export function UploadEntryForm({
  section,
  initialNotice,
  accept,
  maxUploadLabel,
}: UploadEntryFormProps) {
  const mutation = useInAppMutation({
    action: "/app/entries/upload",
    initialNotice,
  });

  return (
    <form
      action="/app/entries/upload"
      method="post"
      encType="multipart/form-data"
      onSubmit={mutation.submit}
      className="space-y-4 rounded-[1.5rem] border border-[rgba(181,91,62,0.22)] bg-[rgba(255,245,240,0.92)] p-5"
    >
      <input type="hidden" name="section" value={section} />

      <div>
        <p className="flex items-center gap-2 font-semibold text-stone-900">
          <Upload className="size-4" />
          File upload
        </p>
        <p className="mt-1 text-sm text-stone-600">
          TXT, Markdown, CSV, and JSON only, up to {maxUploadLabel} each.
        </p>
      </div>

      {mutation.notice ? (
        <InlineNotice
          kind={mutation.notice.kind}
          title="Upload update"
          message={mutation.notice.message}
          actionHref={mutation.notice.actionHref}
          actionLabel={mutation.notice.actionLabel}
        />
      ) : null}

      <label className="block space-y-2">
        <span className="text-sm text-stone-600">Title</span>
        <input
          name="title"
          required
          placeholder={`${sentenceCase(section)} source file`}
          disabled={mutation.pending}
          className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950 disabled:cursor-not-allowed disabled:opacity-60"
        />
      </label>

      <label className="block space-y-2">
        <span className="text-sm text-stone-600">File</span>
        <input
          name="file"
          type="file"
          accept={accept}
          required
          disabled={mutation.pending}
          className="w-full rounded-2xl border border-dashed border-stone-300 bg-white px-4 py-3 text-sm disabled:cursor-not-allowed disabled:opacity-60"
        />
      </label>

      <button
        type="submit"
        disabled={mutation.pending}
        aria-disabled={mutation.pending}
        className="rounded-full border border-stone-950 px-4 py-2.5 text-sm font-semibold text-stone-950 transition hover:bg-stone-950 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        {mutation.pending ? "Uploading and starting extraction..." : "Upload file"}
      </button>
      {mutation.pending ? (
        <PendingState message="Uploading, validating, saving source material, and starting extraction automatically." />
      ) : null}
    </form>
  );
}
