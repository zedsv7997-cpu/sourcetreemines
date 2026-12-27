import { cn } from "cn"
import { Loader2Icon } from "lucide-react"
import { t } from "@/text"

/** Xoay thẻ bọc ngoài: xoay thẳng svg thì cả cửa sổ phải xếp lại lớp vẽ ở từng khung hình. */
function Spinner({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span data-slot="spinner" role="status" aria-label={t.loading} className={cn("block size-4 animate-spin", className)} {...props}><Loader2Icon className="size-full" /></span>
  )
}

export { Spinner }
