"use client"

import * as React from "react"
import { XIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"

// Dónde se están montando los `children`: en línea (md+) o dentro de la hoja.
// Sirve a un consumidor que en línea colapsa parte de sus controles y en la
// hoja tiene que mostrarlos siempre (EventFiltersBar, design D24).
const SurfaceContext = React.createContext<"inline" | "sheet">("inline")

function useFilterSheetSurface() {
  return React.useContext(SurfaceContext)
}

export interface ActiveFilter {
  id: string
  // Texto visible del chip; el nombre accesible es "Quitar filtro: <label>".
  label: string
  onRemove: () => void
}

/*
 * Búsqueda siempre visible + filtros en línea (md+) o en hoja inferior
 * (mobile), design D13. Los filtros se aplican en vivo desde el padre: acá no
 * hay estado borrador ni "aplicar". La lista de filtros activos es
 * obligatoria para que, con la hoja cerrada, un filtro escondido no parezca
 * falta de datos (de ahí salen el contador y los chips).
 */
function FilterSheet({
  title,
  search,
  activeFilters,
  resultCount,
  onClear,
  className,
  children,
}: {
  title?: string
  search?: React.ReactNode
  activeFilters: ActiveFilter[]
  resultCount?: number
  onClear: () => void
  className?: string
  children: React.ReactNode
}) {
  const t = useTranslations("filterSheet")
  const [open, setOpen] = React.useState(false)
  const count = activeFilters.length

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center gap-2">
        {search && <div className="min-w-0 flex-1">{search}</div>}
        <Button
          type="button"
          variant="outline"
          className="md:hidden"
          onClick={() => setOpen(true)}
        >
          {count > 0 ? t("buttonWithCount", { count }) : t("button")}
        </Button>
      </div>

      {count > 0 && (
        <div className="flex flex-wrap gap-2 md:hidden">
          {activeFilters.map((filter) => (
            <Button
              key={filter.id}
              type="button"
              variant="secondary"
              size="sm"
              aria-label={t("removeFilter", { label: filter.label })}
              onClick={filter.onRemove}
            >
              {filter.label}
              <XIcon aria-hidden="true" />
            </Button>
          ))}
        </div>
      )}

      {/* Con la hoja abierta no se monta en línea: ids únicos para htmlFor y
          sin efectos dobles. Cerrada, `hidden md:block` la muestra solo en md+. */}
      {/* empty:hidden: si los children no renderizan nada en línea, el
          contenedor vacío no suma un `gap` fantasma en md+. */}
      {!open && <div className="hidden empty:hidden md:block">{children}</div>}

      <Sheet open={open} onOpenChange={setOpen}>
        {/* overflow-hidden: scrollea el cuerpo, no la hoja, y el pie queda
            fijo abajo; el pb-safe por defecto de la hoja cubre la safe-area. */}
        <SheetContent
          side="bottom"
          aria-describedby={undefined}
          className="gap-0 overflow-hidden p-0"
        >
          <SheetHeader className="pr-14">
            <SheetTitle>{title ?? t("title")}</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
            <SurfaceContext.Provider value="sheet">{children}</SurfaceContext.Provider>
          </div>
          <div className="flex gap-2 border-t px-4 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={count === 0}
              onClick={onClear}
            >
              {t("clear")}
            </Button>
            <Button
              type="button"
              className="flex-1"
              onClick={() => setOpen(false)}
            >
              {resultCount === undefined
                ? t("close")
                : t("showResults", { count: resultCount })}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

export { FilterSheet, useFilterSheetSurface }
