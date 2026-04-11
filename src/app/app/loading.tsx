export default function AppLoading() {
  return (
    <div className="space-y-6">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-sm">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
          Loading
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-stone-700">
          Preparing the current user state, latest extraction jobs, and approved memory snapshot.
        </p>
        <div className="mt-4 h-10 w-2/3 animate-pulse rounded-2xl bg-stone-200" />
        <div className="mt-4 h-5 w-full animate-pulse rounded-xl bg-stone-100" />
        <div className="mt-3 h-5 w-5/6 animate-pulse rounded-xl bg-stone-100" />
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="rounded-[1.75rem] border border-stone-300/70 bg-white/85 p-5 shadow-sm"
          >
            <div className="h-4 w-24 animate-pulse rounded bg-stone-100" />
            <div className="mt-4 h-10 w-16 animate-pulse rounded bg-stone-200" />
          </div>
        ))}
      </section>
    </div>
  );
}
