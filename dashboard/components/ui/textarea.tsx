import * as React from "react"

import { cn } from "@/lib/utils"

// Primitiva del `TEXTAREA_CLASS` que repetían los diálogos de feedback
// (design D14). React 19: `ref` llega como prop, igual que en `Input`.
// 16 px salvo con puntero fino: un iPad táctil >= md también hace zoom.
// Alto: `min-h-16` (64 px) ya supera los 44 táctiles en todo puntero. NO se
// usa `pointer-coarse:min-h-11`: esa media query va después en el CSS y le
// ganaría al `min-h-24`/`min-h-28` del call site, ACHICANDO el campo en táctil.
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-16 w-full min-w-0 resize-y rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-[3px] aria-[invalid=true]:ring-destructive/20 pointer-fine:text-sm dark:bg-input/30 dark:aria-[invalid=true]:border-destructive/50 dark:aria-[invalid=true]:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
