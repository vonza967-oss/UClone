import { Upload } from "lucide-react";

import { requireCurrentUser } from "@/lib/auth/auth";
import { listEntriesBySection } from "@/lib/data";
import { SECTION_DESCRIPTIONS, SECTION_OPTIONS } from "@/lib/constants";
import { formatDateTime, sentenceCase } from "@/lib/utils";

export default async function EntriesPage() {
  const user = await requireCurrentUser();
  const entries = await listEntriesBySection(user.id);

  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
          Ingestion
        </p>
        <h2 className="mt-3 font-display text-4xl text-stone-950">
          Write, paste, and upload into every section
        </h2>
        <p className="mt-4 max-w-3xl text-stone-700">
          Every submission becomes a raw entry. Uploads are stored as file
          records, then mirrored into raw entries so extraction always has a
          durable source trail.
        </p>
      </section>

      <div className="grid gap-6">
        {SECTION_OPTIONS.map((section) => {
          const sectionEntries = entries.filter((entry) => entry.section === section);

          return (
            <section
              key={section}
              className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm"
            >
              <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr_0.85fr]">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                    {section}
                  </p>
                  <h3 className="mt-3 font-display text-3xl text-stone-950">
                    {sentenceCase(section)}
                  </h3>
                  <p className="mt-3 text-sm leading-7 text-stone-700">
                    {SECTION_DESCRIPTIONS[section]}
                  </p>

                  <form action="/app/extract" method="post" className="mt-5">
                    <input type="hidden" name="section" value={section} />
                    <button
                      type="submit"
                      className="rounded-full bg-stone-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-800"
                    >
                      Run extraction for {sentenceCase(section)}
                    </button>
                  </form>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <form
                    action="/app/entries/text"
                    method="post"
                    className="space-y-4 rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5"
                  >
                    <input type="hidden" name="section" value={section} />

                    <div>
                      <p className="font-semibold text-stone-900">Write or paste</p>
                      <p className="mt-1 text-sm text-stone-600">
                        Capture typed notes or pasted material as raw entries.
                      </p>
                    </div>

                    <label className="block space-y-2">
                      <span className="text-sm text-stone-600">Title</span>
                      <input
                        name="title"
                        required
                        className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                      />
                    </label>

                    <label className="block space-y-2">
                      <span className="text-sm text-stone-600">Mode</span>
                      <select
                        name="inputMethod"
                        defaultValue="write"
                        className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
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
                        rows={7}
                        className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                      />
                    </label>

                    <button
                      type="submit"
                      className="rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-deep)]"
                    >
                      Save raw entry
                    </button>
                  </form>

                  <form
                    action="/app/entries/upload"
                    method="post"
                    encType="multipart/form-data"
                    className="space-y-4 rounded-[1.5rem] border border-[rgba(181,91,62,0.22)] bg-[rgba(255,245,240,0.92)] p-5"
                  >
                    <input type="hidden" name="section" value={section} />

                    <div>
                      <p className="flex items-center gap-2 font-semibold text-stone-900">
                        <Upload className="size-4" />
                        File upload
                      </p>
                      <p className="mt-1 text-sm text-stone-600">
                        Text, markdown, JSON, and CSV files extract best.
                      </p>
                    </div>

                    <label className="block space-y-2">
                      <span className="text-sm text-stone-600">Title</span>
                      <input
                        name="title"
                        required
                        className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                      />
                    </label>

                    <label className="block space-y-2">
                      <span className="text-sm text-stone-600">File</span>
                      <input
                        name="file"
                        type="file"
                        required
                        className="w-full rounded-2xl border border-dashed border-stone-300 bg-white px-4 py-3 text-sm"
                      />
                    </label>

                    <button
                      type="submit"
                      className="rounded-full border border-stone-950 px-4 py-2.5 text-sm font-semibold text-stone-950 transition hover:bg-stone-950 hover:text-white"
                    >
                      Upload file
                    </button>
                  </form>
                </div>

                <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-stone-900">Recent raw entries</p>
                    <span className="rounded-full bg-white px-3 py-1 text-xs text-stone-600">
                      {sectionEntries.length}
                    </span>
                  </div>

                  <div className="mt-4 space-y-3">
                    {sectionEntries.length === 0 ? (
                      <p className="text-sm text-stone-600">
                        No raw entries yet for this section.
                      </p>
                    ) : (
                      sectionEntries.map((entry) => (
                        <article
                          key={entry.id}
                          id={`entry-${entry.id}`}
                          className="scroll-mt-32 rounded-[1.25rem] border border-stone-200 bg-white p-4"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <h4 className="font-semibold text-stone-900">{entry.title}</h4>
                            <span className="rounded-full bg-stone-100 px-3 py-1 text-xs uppercase tracking-[0.15em] text-stone-600">
                              {entry.inputMethod}
                            </span>
                          </div>
                          <p className="mt-2 line-clamp-4 text-sm leading-6 text-stone-700">
                            {entry.contentText}
                          </p>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs uppercase tracking-[0.15em] text-stone-500">
                            <p>{formatDateTime(entry.createdAt)}</p>
                            <p>Entry {entry.id.slice(0, 8)}</p>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
