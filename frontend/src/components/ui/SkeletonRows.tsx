/** Rows keep the final geometry — no jump when data lands (States artboard). */
export default function SkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex h-(--size-row-comfy) animate-pulse items-center gap-3 rounded-md border border-line bg-surface px-4">
          <span className="h-3 w-24 rounded-xs bg-sunken" />
          <span className="h-6 w-(--size-bar) rounded-full bg-sunken" />
          <span className="h-3 flex-grow rounded-xs bg-sunken" />
          <span className="h-3 w-9 rounded-xs bg-sunken" />
        </div>
      ))}
    </div>
  )
}
