"use client"

import * as React from "react"

import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"

/*
 * Menú desplegable en escritorio, hoja inferior en mobile (design D12).
 *
 * El root es SIEMPRE un DropdownMenu controlado, así que el trigger es
 * idéntico en el SSR y en el cliente. El ancho se consulta recién al abrir
 * (dentro de onOpenChange), nunca en el render: no hay estado dependiente del
 * viewport que pueda romper la hidratación. jsdom no trae matchMedia y cae al
 * modo escritorio.
 */
const MOBILE_QUERY = "(max-width: 767px)"

type Mode = "menu" | "sheet"

interface RootContextValue {
  title: string
  sheetOpen: boolean
  setSheetOpen: (open: boolean) => void
  triggerRef: React.RefObject<HTMLButtonElement | null>
}

const RootContext = React.createContext<RootContextValue | null>(null)
// En qué superficie se está renderizando un ítem: el mismo `children` se
// monta como DropdownMenuItem (menú) o como <button> de 48 px (hoja).
const ModeContext = React.createContext<Mode>("menu")

function useRoot(component: string): RootContextValue {
  const ctx = React.useContext(RootContext)
  if (!ctx) throw new Error(`${component} debe usarse dentro de <ResponsiveMenu>`)
  return ctx
}

function ResponsiveMenu({
  title,
  onOpenChange,
  children,
}: {
  // Título accesible de la hoja; no se ve en md+.
  title: string
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
}) {
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [sheetOpen, setSheetOpenState] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)

  const setSheetOpen = React.useCallback(
    (open: boolean) => {
      setSheetOpenState(open)
      onOpenChange?.(open)
    },
    [onOpenChange]
  )

  const handleMenuOpenChange = (open: boolean) => {
    if (open && window.matchMedia?.(MOBILE_QUERY).matches) {
      // Mobile: el dropdown queda cerrado y se abre la hoja.
      setSheetOpen(true)
      return
    }
    setMenuOpen(open)
    onOpenChange?.(open)
  }

  return (
    <RootContext.Provider value={{ title, sheetOpen, setSheetOpen, triggerRef }}>
      <DropdownMenu open={menuOpen} onOpenChange={handleMenuOpenChange}>
        {children}
      </DropdownMenu>
    </RootContext.Provider>
  )
}

function ResponsiveMenuTrigger(
  props: React.ComponentProps<typeof DropdownMenuTrigger>
) {
  const { triggerRef } = useRoot("ResponsiveMenuTrigger")
  // shortcut: un `ref` del call site se ignora; nadie lo pasa hoy.
  return <DropdownMenuTrigger {...props} ref={triggerRef} />
}

function ResponsiveMenuContent({
  align,
  collisionPadding,
  className,
  sheetClassName,
  children,
}: {
  align?: "start" | "center" | "end"
  collisionPadding?: number
  className?: string
  sheetClassName?: string
  children: React.ReactNode
}) {
  const { title, sheetOpen, setSheetOpen, triggerRef } = useRoot(
    "ResponsiveMenuContent"
  )
  return (
    <>
      <DropdownMenuContent
        align={align}
        collisionPadding={collisionPadding}
        className={className}
      >
        <ModeContext.Provider value="menu">{children}</ModeContext.Provider>
      </DropdownMenuContent>
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="bottom"
          aria-describedby={undefined}
          className={cn("gap-0 p-0", sheetClassName)}
          onCloseAutoFocus={(event) => {
            // La hoja no tiene trigger propio: el foco vuelve al del menú.
            event.preventDefault()
            triggerRef.current?.focus()
          }}
        >
          <SheetHeader className="pr-14">
            <SheetTitle>{title}</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col px-2">
            <ModeContext.Provider value="sheet">{children}</ModeContext.Provider>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}

function ResponsiveMenuItem({
  onSelect,
  disabled,
  className,
  children,
}: {
  onSelect?: () => void
  disabled?: boolean
  className?: string
  children: React.ReactNode
}) {
  const mode = React.useContext(ModeContext)
  const { setSheetOpen } = useRoot("ResponsiveMenuItem")
  if (mode === "menu") {
    return (
      <DropdownMenuItem
        disabled={disabled}
        className={className}
        onSelect={() => onSelect?.()}
      >
        {children}
      </DropdownMenuItem>
    )
  }
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        "flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-base outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0",
        className
      )}
      onClick={() => {
        onSelect?.()
        setSheetOpen(false)
      }}
    >
      {children}
    </button>
  )
}

function ResponsiveMenuLabel({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  const mode = React.useContext(ModeContext)
  if (mode === "menu") {
    return <DropdownMenuLabel className={className}>{children}</DropdownMenuLabel>
  }
  return (
    <div
      className={cn(
        "px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground",
        className
      )}
    >
      {children}
    </div>
  )
}

function ResponsiveMenuSeparator() {
  const mode = React.useContext(ModeContext)
  if (mode === "menu") return <DropdownMenuSeparator />
  return <div role="separator" className="my-1 h-px bg-border" />
}

export {
  ResponsiveMenu,
  ResponsiveMenuContent,
  ResponsiveMenuItem,
  ResponsiveMenuLabel,
  ResponsiveMenuSeparator,
  ResponsiveMenuTrigger,
}
