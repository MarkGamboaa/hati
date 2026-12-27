export function ContentSkeleton() {
  return (
    <div role="status" aria-label="Loading content" className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="h-7 w-28 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
        <div className="h-10 w-36 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
      </div>
      <div className="flex gap-2">
        <div className="h-9 w-16 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
        <div className="h-9 w-28 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
        <div className="h-9 w-20 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
      </div>
      <div className="space-y-5 lg:grid lg:grid-cols-12 lg:gap-8 lg:space-y-0">
        <div className="space-y-3 lg:col-span-7">
          <div className="h-20 w-full animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
          <div className="h-20 w-full animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
          <div className="h-20 w-full animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
        </div>
        <div className="space-y-3 lg:col-span-5">
          <div className="h-44 w-full animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="min-h-dvh bg-background md:pl-68">
      <div className="mx-auto w-full max-w-lg px-4 pt-5 pb-24 md:max-w-5xl md:px-10 md:pt-8">
        <ContentSkeleton />
      </div>
    </div>
  );
}
