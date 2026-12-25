export function PageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-lg space-y-5 px-4 pt-5 pb-24">
      <div className="flex items-center justify-between">
        <div className="h-7 w-24 animate-pulse rounded-lg bg-muted" />
        <div className="h-10 w-36 animate-pulse rounded-full bg-muted" />
      </div>
      <div className="h-36 w-full animate-pulse rounded-2xl bg-muted" />
      <div className="space-y-3">
        <div className="h-20 w-full animate-pulse rounded-2xl bg-muted" />
        <div className="h-20 w-full animate-pulse rounded-2xl bg-muted" />
      </div>
    </div>
  );
}
