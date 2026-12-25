export function PageSkeleton() {
  return (
    <div className="min-h-dvh bg-background md:pl-60">
      <div className="mx-auto w-full max-w-lg space-y-5 px-4 pt-5 pb-24 md:max-w-5xl md:px-8 md:pt-8">
        <div className="flex items-center justify-between">
          <div className="h-7 w-28 animate-pulse rounded-lg bg-muted" />
          <div className="h-10 w-36 animate-pulse rounded-full bg-muted" />
        </div>
        <div className="space-y-5 lg:grid lg:grid-cols-12 lg:gap-6 lg:space-y-0">
          <div className="space-y-4 lg:col-span-7">
            <div className="h-36 w-full animate-pulse rounded-2xl bg-muted" />
            <div className="h-20 w-full animate-pulse rounded-2xl bg-muted" />
          </div>
          <div className="space-y-4 lg:col-span-5">
            <div className="h-44 w-full animate-pulse rounded-2xl bg-muted" />
          </div>
        </div>
      </div>
    </div>
  );
}
