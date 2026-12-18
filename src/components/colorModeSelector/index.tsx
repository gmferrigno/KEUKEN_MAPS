import { useEffect, useRef, useState } from "react";

export interface IColorLegendItem {
    color: string;
    label: string;
}

interface IProps<T extends string> {
    title: string;
    value: T;
    modes: { value: T; label: string }[];
    legend: Record<T, IColorLegendItem[]>;
    onChange: (mode: T) => void;
}

const ColorModeSelector = <T extends string>({ title, value, modes, legend, onChange }: IProps<T>) => {
    const [isOpen, setIsOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        const handleOutside = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [isOpen]);

    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                title={title}
                onClick={() => setIsOpen((prev) => !prev)}
                className={`
                    h-full px-2.5 rounded-dx flex justify-center items-center gap-0.5 cursor-pointer
                    transition-all shadow-xs border
                    ${isOpen ? 'bg-focus-500 border-focus-300' : 'bg-primary-900/80 hover:bg-focus-500/30 border-main/10'}
                `}
            >
                {legend[value].map(({ color, label }) => (
                    <span key={label} className="size-1.5 rounded-full ring-1 ring-white/40" style={{ backgroundColor: color }} />
                ))}
            </button>

            {isOpen && (
                <div className="absolute top-full right-0 mt-2 z-50 w-56 p-2.5 flex flex-col gap-y-2 rounded-dx border border-main/10 shadow-lg bg-primary-900/95 backdrop-blur-xl">
                    <p className="text-xs font-medium text-main/80">{title}</p>
                    <div className="flex gap-0.5 p-0.5 rounded-dx bg-primary-500/30 border border-main/10">
                        {modes.map((mode) => {
                            const isActive = value === mode.value;
                            return (
                                <button
                                    key={mode.value}
                                    type="button"
                                    onClick={() => onChange(mode.value)}
                                    className={`flex-1 py-0.5 rounded-dx text-[11px] cursor-pointer transition-colors ${isActive
                                        ? 'bg-focus-500 text-variant font-medium'
                                        : 'text-main/60 hover:bg-primary-500/40'
                                        }`}
                                >
                                    {mode.label}
                                </button>
                            );
                        })}
                    </div>
                    <div className="flex flex-col gap-y-1">
                        {legend[value].map(({ color, label }) => (
                            <div key={label} className="flex items-center gap-1.5">
                                <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
                                <span className="text-[11px] text-main/70">{label}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

export default ColorModeSelector;
