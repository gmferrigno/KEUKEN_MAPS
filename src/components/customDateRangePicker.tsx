import {
  Button,
  CalendarCell,
  CalendarGrid,
  DateInput,
  DateRangePicker,
  DateSegment,
  Dialog,
  Group,
  Heading,
  Label,
  Popover,
  RangeCalendar,
} from 'react-aria-components';
import { CalendarDate, getLocalTimeZone, today } from '@internationalized/date';
import { ArrowIcon } from '@repo/icons';
import { useMemo, useState } from 'react';
import { CalendarStyles, type TCalendarVariants } from './styles';
import { motion } from 'motion/react';
import type { TPlacement } from '../utils/types/general.types';
import {
  maxEndForOneMonth,
  type DateRangeValue,
} from '../utils/helpers/dateRangeHelpers';

const toCalendarDate = (value: unknown): CalendarDate | null => {
  if (!value) return null;
  if (value instanceof CalendarDate) return value;
  const anyVal = value as { year?: number; month?: number; day?: number };
  if (
    typeof anyVal.year === 'number' &&
    typeof anyVal.month === 'number' &&
    typeof anyVal.day === 'number'
  ) {
    return new CalendarDate(anyVal.year, anyVal.month, anyVal.day);
  }
  return null;
};

interface IProps {
  title?: string | null;
  minValue?: CalendarDate | null;
  maxValue?: CalendarDate | null;
  /** Hard cap for span (default: one month from start). */
  enforceOneMonth?: boolean;
  handleChange: (value: DateRangeValue | null) => void;
  isInvalid?: boolean;
  variant?: TCalendarVariants;
  value?: DateRangeValue | null;
  isDisabled?: boolean;
  placement?: TPlacement;
  className?: string;
}

const CustomDateRangePicker = (props: IProps) => {
  const {
    title = null,
    minValue,
    handleChange,
    isInvalid = false,
    variant = 'form',
    maxValue,
    value = null,
    isDisabled = false,
    placement = 'bottom start',
    className = '',
    enforceOneMonth = true,
  } = props;

  const [isOpen, setIsOpen] = useState(false);
  const todayDate = today(getLocalTimeZone());
  const effectiveMax = maxValue ?? todayDate;

  const rangeMaxValue = useMemo(() => {
    if (!enforceOneMonth || !value?.start) return effectiveMax;
    const monthCap = maxEndForOneMonth(value.start);
    return monthCap.compare(effectiveMax) < 0 ? monthCap : effectiveMax;
  }, [enforceOneMonth, value?.start, effectiveMax]);

  return (
    <DateRangePicker
      value={(value as any) ?? null}
      onChange={(v: any) => {
        const start = toCalendarDate(v?.start);
        const end = toCalendarDate(v?.end);
        if (!start || !end) {
          handleChange(null);
          return;
        }
        handleChange({ start, end });
      }}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      className="w-full"
      minValue={(minValue as any) ?? undefined}
      maxValue={(rangeMaxValue as any) ?? undefined}
      isInvalid={isInvalid}
      isDisabled={isDisabled}
    >
      <div className="flex flex-col justify-center items-center w-full group" data-disabled={isDisabled}>
        {title ? (
          <Label className={`text-main font-bold text-sm mb-1 ${isDisabled ? 'opacity-40' : ''}`}>
            {title}
          </Label>
        ) : null}

        <Group className={`${CalendarStyles(variant).group} ${className}`} isDisabled={isDisabled}>
          <div className="flex items-center gap-1 px-1 min-w-0 flex-1">
            <DateInput slot="start" className={CalendarStyles(variant).input}>
              {(segment) => (
                <DateSegment
                  className="focus:outline-1 outline-focus-300 rounded-dx p-0.5 text-main text-xs"
                  segment={segment}
                />
              )}
            </DateInput>
            <span className="text-main/50 text-xs shrink-0">–</span>
            <DateInput slot="end" className={CalendarStyles(variant).input}>
              {(segment) => (
                <DateSegment
                  className="focus:outline-1 outline-focus-300 rounded-dx p-0.5 text-main text-xs"
                  segment={segment}
                />
              )}
            </DateInput>
          </div>
          <Button isDisabled={isDisabled} className={CalendarStyles(variant).button}>
            <motion.div animate={{ rotate: isOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
              <ArrowIcon className={`size-4 ${isDisabled ? 'fill-main/40' : 'fill-main'}`} />
            </motion.div>
          </Button>
        </Group>

        <Popover
          placement={placement}
          style={{ width: 'var(--trigger-width)', minWidth: '320px' }}
          className="!z-99999999"
        >
          <motion.div
            className={CalendarStyles(variant).popover}
            initial={{ opacity: 0, scale: 0.95, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 4 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <Dialog>
              <RangeCalendar className="w-full">
                <header className="flex justify-between items-center mb-3">
                  <Button
                    slot="previous"
                    className="cursor-pointer p-1 rounded-dx hover:bg-primary-500/20 transition-opacity data-[disabled]:opacity-30 data-[disabled]:cursor-not-allowed"
                  >
                    <ArrowIcon className="size-4 fill-main rotate-90 data-[disabled]:fill-main/30" />
                  </Button>
                  <Heading className="capitalize text-main font-semibold text-sm" />
                  <Button
                    slot="next"
                    className="cursor-pointer p-1 rounded-dx hover:bg-primary-500/20 transition-opacity data-[disabled]:opacity-30 data-[disabled]:cursor-not-allowed"
                  >
                    <ArrowIcon className="size-4 fill-main -rotate-90 data-[disabled]:fill-main/30" />
                  </Button>
                </header>
                <CalendarGrid className="w-full text-main">
                  {(date) => (
                    <CalendarCell className={CalendarStyles(variant).cell} date={date} />
                  )}
                </CalendarGrid>
              </RangeCalendar>
            </Dialog>

            <footer className="w-full flex justify-between items-center mt-2 pt-2 border-t border-main/10">
              <p className="text-[10px] text-main/50">Máximo 1 mes</p>
              <Button
                onPress={() => {
                  const t = today(getLocalTimeZone());
                  handleChange({ start: t, end: t });
                  setIsOpen(false);
                }}
                className="px-3 py-1 shadow-sm shadow-black/15 rounded-dx text-variant text-xs font-medium bg-focus-500 active:bg-focus-500/80 cursor-pointer"
              >
                Hoy
              </Button>
            </footer>
          </motion.div>
        </Popover>
      </div>
    </DateRangePicker>
  );
};

export default CustomDateRangePicker;
