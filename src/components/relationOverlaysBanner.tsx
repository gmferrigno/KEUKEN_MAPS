import { AnimatePresence, motion } from "motion/react";

interface IProps {
  count: number;
  /** Singular label, e.g. "relación a órdenes" / "punto de visita" */
  singularLabel: string;
  /** Plural label, e.g. "relaciones a órdenes" / "puntos de visita" */
  pluralLabel: string;
  onClear: () => void;
}

const RelationOverlaysBanner = ({ count, singularLabel, pluralLabel, onClear }: IProps) => {
  return (
    <AnimatePresence>
      {count > 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="absolute bottom-6 left-1/2 -translate-x-1/2 z-[900] pointer-events-auto"
        >
          <div className="flex items-center gap-3 px-3.5 py-2.5 bg-primary-950/90 backdrop-blur-xl border border-main/10 rounded-dx shadow-2xl">
            <div className="flex flex-col min-w-0">
              <p className="text-main text-xs font-semibold leading-tight">
                {count} {count === 1 ? singularLabel : pluralLabel} visible{count === 1 ? "" : "s"}
              </p>
              <p className="text-main/50 text-[10px] leading-tight mt-0.5">
                Click derecho en un PDV para ocultar uno
              </p>
            </div>
            <button
              type="button"
              onClick={onClear}
              className="shrink-0 px-3 py-1.5 rounded-dx text-xs font-semibold text-variant bg-focus-500 hover:bg-focus-300 transition-colors shadow-xs"
            >
              Ocultar todo
            </button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};

export default RelationOverlaysBanner;
