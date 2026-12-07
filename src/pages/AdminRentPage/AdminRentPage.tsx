/**
 * @file Движение денег за аренду студии.
 * На странице цель, тихий ряд «По долям» и короткий список людей.
 * Журнал, отметка платежа, настройки и карточка человека открываются окном.
 * Онлайн-оплаты нет.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import {
    ChevronRightIcon,
    ListIcon,
    PeopleIcon,
    PlusIcon,
    SplitIcon,
    TargetIcon,
    TrashIcon,
} from '@/components/Icons/Icons.tsx';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { APIGetUsers } from '@/api/user.api.ts';
import {
    APIAddRentContributor,
    APIDeleteRentIncome,
    APIDeleteRentMonth,
    APIDeleteRentPayment,
    APIGetRentAdmin,
    APIRecordRentMovement,
    APIRecordRentPayment,
    APIRemoveRentContributor,
    APIResetRentLedger,
    APISetRentRate,
    APISetRentTarget,
    APIWaiveRentMonth,
    readRentError,
} from '@/api/rent.api.ts';
import { retryOnceIfUnauthorized } from '@/api/retryUnauthorized.ts';
import type { IUser } from '@/types/user.types.ts';
import ui from '@/theme/ui.module.css';
import css from './AdminRentPage.module.css';
import {
    RENT_MAX_RUBLES,
    applicableRentRate,
    formatRentDueLabel,
    formatRentMonthFrom,
    formatRentMonthTitle,
    formatRentStillNeeded,
    formatRentTargetGap,
    formatRubles,
    rentDisplayName,
    rentStatusText,
    shiftRentMonth,
    summarizeRentMonth,
    type RentAdminResponse,
    type RentContributorView,
    type RentCurrentSummary,
    type RentMonthView,
    type RentPaymentLogEntry,
    type SetRentRateResult,
} from '../../../shared/rentLedger.ts';

/** Окно с журналом, формой или карточкой человека. Подтверждения живут отдельно. */
type RentSheet =
    | { kind: 'payments' }
    | { kind: 'mark' }
    | { kind: 'rate' }
    | { kind: 'target' }
    | { kind: 'roster' }
    | { kind: 'person'; userId: string }
    | null;

/** Диалог подтверждения поверх страницы или карточки человека. */
type RentDialog =
    | { kind: 'partial'; userId: string; month: string; outstanding: number; name: string }
    | { kind: 'waive'; userId: string; month: string; name: string; title: string }
    | { kind: 'remove'; userId: string; name: string }
    | {
        kind: 'deletePayment';
        source: 'charge' | 'income';
        userId: string | null;
        month: string;
        paymentId: string;
        amount: number;
        name: string;
    }
    | { kind: 'deleteMonth'; userId: string; month: string; name: string; title: string }
    | { kind: 'reset' }
    | null;

/**
 * Дата платежа по календарю Москвы.
 * @param iso Метка из журнала
 * @returns Короткая дата
 */
const formatPaidOn = (iso: string): string => (
    new Date(iso).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
);

/**
 * Целые рубли из поля. Пустое и дробное значение не проходят.
 * @param raw Текст поля
 * @returns Сумма или null
 */
const parseRubles = (raw: string): number | null => {
    const trimmed = raw.trim().replace(/\s+/g, '');
    if (!/^\d+$/.test(trimmed)) {
        return null;
    }
    const value = Number(trimmed);
    if (!Number.isInteger(value) || value < 1 || value > RENT_MAX_RUBLES) {
        return null;
    }
    return value;
};

/**
 * Цвет чипа статуса. Списание серое, просрочка красная, оплата зелёная.
 * @param month Месяц
 * @returns Классы чипа
 */
const statusChipClass = (month: RentMonthView): string => {
    if (month.status === 'paid') {
        return `${ui.chip} ${ui.chipStatic} ${ui.chipShooting}`;
    }
    if (month.status === 'waived') {
        return `${ui.chip} ${ui.chipStatic} ${css.chipMuted}`;
    }
    if (month.overdue) {
        return `${ui.chip} ${ui.chipStatic} ${ui.chipRecording}`;
    }
    return `${ui.chip} ${ui.chipStatic} ${ui.chipRehearsal}`;
};

/**
 * Насколько полоска цели заполнена. Выше цели она остаётся полной.
 * @param income Все деньги месяца
 * @param target Цель или null, если её ещё нет
 * @returns Проценты от 0 до 100 либо null, если цель не задана
 */
const rentGoalPercent = (income: number, target: number | null): number | null => {
    if (target == null || target <= 0) {
        return null;
    }
    return Math.max(0, Math.min(100, (income / target) * 100));
};

/**
 * Просматриваемый месяц первым. Остальные — от новых к старым, как история.
 * @param months Месяцы человека
 * @param viewedMonth Ключ на экране
 * @returns Порядок для карточки
 */
const orderPersonMonths = (months: readonly RentMonthView[], viewedMonth: string): RentMonthView[] => (
    [...months].sort((left, right) => {
        if (left.month === viewedMonth) {
            return -1;
        }
        if (right.month === viewedMonth) {
            return 1;
        }
        return right.month.localeCompare(left.month);
    })
);

/**
 * Кто делит долю в просматриваемом месяце.
 * Сначала просрочка, затем прочий остаток, затем закрытые месяцы.
 * @param contributors Участники журнала
 * @param viewedMonth Ключ на экране
 * @returns Строки списка без кнопок действий
 */
const shareRowsForMonth = (
    contributors: readonly RentContributorView[],
    viewedMonth: string,
): { userId: string; name: string; month: RentMonthView }[] => {
    const rows: { userId: string; name: string; month: RentMonthView }[] = [];
    for (const person of contributors) {
        const month = person.months.find((entry) => entry.month === viewedMonth);
        if (!month) {
            continue;
        }
        rows.push({ userId: person.userId, name: person.displayName, month });
    }
    const rank = (month: RentMonthView): number => {
        if (month.overdue && month.outstanding > 0) {
            return 0;
        }
        if (month.outstanding > 0) {
            return 1;
        }
        return 2;
    };
    rows.sort((left, right) => {
        const byRank = rank(left.month) - rank(right.month);
        if (byRank !== 0) {
            return byRank;
        }
        if (left.month.outstanding !== right.month.outstanding) {
            return right.month.outstanding - left.month.outstanding;
        }
        return left.name.localeCompare(right.name, 'ru');
    });
    return rows;
};

/**
 * Одна карточка цели месяца: что пришло, полоска и сколько ещё нужно.
 * Фразы «Цель закрыта» и «Больше цели на …» берутся из formatRentStillNeeded.
 * @param props.summary Итоги выбранного месяца
 * @returns Карточка
 */
const GoalCard: React.FC<{ summary: RentCurrentSummary }> = ({ summary }) => {
    const target = summary.targetRubles;
    const percent = rentGoalPercent(summary.income, target);
    const arrived = target == null
        ? `Пришло ${formatRubles(summary.income)}`
        : `Пришло ${formatRubles(summary.income)} из ${formatRubles(target)}`;
    return (
        <div className={css.goal}>
            <div className={css.goalHead}>
                <TargetIcon className={css.figureIcon} />
                <div className={css.goalCopy}>
                    <p className={css.goalCaption}>
                        {target == null ? 'цель ещё не задана' : `цель ${formatRubles(target)}`}
                    </p>
                    <p className={css.goalMain}>{arrived}</p>
                </div>
            </div>
            {percent != null && target != null ? (
                <div
                    className={css.track}
                    role="progressbar"
                    aria-label="Пришло к цели"
                    aria-valuemin={0}
                    aria-valuemax={target}
                    aria-valuenow={Math.min(target, Math.max(0, summary.income))}
                    aria-valuetext={summary.stillNeeded == null ? undefined : formatRentStillNeeded(summary.stillNeeded)}
                >
                    <div className={css.fill} style={{ width: `${percent}%` }} />
                </div>
            ) : null}
            {summary.stillNeeded != null ? (
                <p className={css.goalRemain}>{formatRentStillNeeded(summary.stillNeeded)}</p>
            ) : null}
        </div>
    );
};

/**
 * Части полоски «По долям» от начисленного: принято, ещё не просрочено, просрочено.
 * Списание и прочий разрыв остаются фоном дорожки.
 * @param summary Итоги месяца
 * @returns Доли для flex-grow или null, если начислений нет
 */
const shareSplitParts = (summary: RentCurrentSummary): { paid: number; open: number; late: number } | null => {
    const billed = summary.billed;
    if (billed <= 0) {
        return null;
    }
    const paid = Math.max(0, Math.min(summary.paid, billed));
    const late = Math.max(0, Math.min(summary.overdue, billed - paid));
    const open = Math.max(0, Math.min(Math.max(0, summary.outstanding - summary.overdue), billed - paid - late));
    return { paid, open, late };
};

/**
 * Тихие итоги долей. Это не вторая «сколько ещё до цели».
 * Строка разрыва есть, только когда начисления не совпали с целью.
 * «Не из списка» — только когда приход и принятое различаются.
 * Полоска серая: принято, остаток, просрочка.
 * @param props.summary Итоги выбранного месяца
 * @returns Блок «По долям»
 */
const ShareFigures: React.FC<{ summary: RentCurrentSummary }> = ({ summary }) => {
    const gap = summary.billedGap == null || summary.billedGap === 0
        ? ''
        : formatRentTargetGap('billed', summary.billedGap);
    const outside = summary.income - summary.paid;
    const split = shareSplitParts(summary);
    return (
        <div className={css.shares}>
            <p className={css.sharesLabel}>
                <SplitIcon className={css.figureIcon} />
                По долям
            </p>
            <div className={css.quiet}>
                <p className={css.figures}>Начислено {formatRubles(summary.billed)}</p>
                <p className={css.figures}>Принято {formatRubles(summary.paid)}</p>
                <p className={css.figures}>Осталось по долям {formatRubles(summary.outstanding)}</p>
            </div>
            {split ? (
                <div
                    className={css.split}
                    role="img"
                    aria-label={`По долям: принято ${formatRubles(summary.paid)}, просрочено ${formatRubles(summary.overdue)}, осталось ${formatRubles(summary.outstanding)}`}
                >
                    {split.paid > 0 ? <span className={css.splitPaid} style={{ flexGrow: split.paid }} /> : null}
                    {split.open > 0 ? <span className={css.splitOpen} style={{ flexGrow: split.open }} /> : null}
                    {split.late > 0 ? <span className={css.splitLate} style={{ flexGrow: split.late }} /> : null}
                </div>
            ) : null}
            {gap ? <p className={css.figures}>{gap}</p> : null}
            {summary.overdue > 0 ? (
                <p className={css.overdueLine}>Просрочено {formatRubles(summary.overdue)}</p>
            ) : null}
            {outside > 0 ? (
                <p className={css.figures}>ещё {formatRubles(outside)} пришли не из списка</p>
            ) : null}
        </div>
    );
};

/**
 * Короткий список людей за просматриваемый месяц: имя, статус, остаток.
 * Нажатие открывает историю и действия, на странице их нет.
 * @param props.contributors Участники журнала
 * @param props.viewedMonth Ключ на экране
 * @param props.onOpen Открыть карточку человека
 * @returns Список или null, если делить долю некому
 */
const ShareList: React.FC<{
    contributors: readonly RentContributorView[];
    viewedMonth: string;
    onOpen: (userId: string) => void;
}> = ({ contributors, viewedMonth, onOpen }) => {
    if (contributors.length === 0) {
        return null;
    }
    const rows = shareRowsForMonth(contributors, viewedMonth);
    return (
        <div className={css.shareList}>
            <p className={css.sharesLabel} id="rent-share-people">Кто в списке</p>
            {rows.length === 0 ? (
                <p className={css.figures}>В этом месяце в списке никого.</p>
            ) : (
                <ul className={css.shareRows} aria-labelledby="rent-share-people">
                    {rows.map((row) => (
                        <li key={row.userId}>
                            <button
                                type="button"
                                className={css.shareRow}
                                aria-haspopup="dialog"
                                aria-label={`${row.name}, ${rentStatusText(row.month.status, row.month.overdue)}, ${formatRubles(row.month.outstanding)}`}
                                onClick={() => onOpen(row.userId)}
                            >
                                <span className={css.shareName}>{row.name}</span>
                                <span className={statusChipClass(row.month)}>
                                    {rentStatusText(row.month.status, row.month.overdue)}
                                </span>
                                <span className={css.shareRest}>{formatRubles(row.month.outstanding)}</span>
                                <ChevronRightIcon className={css.chevron} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

/**
 * Журнал аренды для admin и super_admin.
 * @returns Страница /admin/rent
 */
export const AdminRentPage: React.FC = () => {
    const [ledger, setLedger] = useState<RentAdminResponse | null>(null);
    const [users, setUsers] = useState<IUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [amount, setAmount] = useState('');
    const [when, setWhen] = useState<'current' | 'next'>('next');
    const [targetAmount, setTargetAmount] = useState('');
    const [targetWhen, setTargetWhen] = useState<'current' | 'next'>('next');
    const [candidateId, setCandidateId] = useState('');
    const [waiveOnAdd, setWaiveOnAdd] = useState(false);
    const [busy, setBusy] = useState(false);
    const [dialog, setDialog] = useState<RentDialog>(null);
    const [sheet, setSheet] = useState<RentSheet>(null);
    const [partialAmount, setPartialAmount] = useState('');
    const [monthCursor, setMonthCursor] = useState<string | null>(null);
    const [payerChoice, setPayerChoice] = useState('');
    const [payerName, setPayerName] = useState('');
    const [paymentAmount, setPaymentAmount] = useState('');
    const [paymentDate, setPaymentDate] = useState('');
    const [paymentNote, setPaymentNote] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [ledgerResponse, usersResponse] = await Promise.all([
                retryOnceIfUnauthorized(() => APIGetRentAdmin()),
                retryOnceIfUnauthorized(() => APIGetUsers()),
            ]);
            if (!ledgerResponse.ok) {
                setError(await readRentError(ledgerResponse, 'Не удалось открыть аренду'));
                return;
            }
            setLedger(await ledgerResponse.json() as RentAdminResponse);
            if (usersResponse.ok) {
                setUsers(await usersResponse.json() as IUser[]);
            }
            setError(null);
        } catch (err) {
            console.error(err);
            setError('Не удалось открыть аренду');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    /**
     * Выполняет правку и подставляет свежий журнал.
     * @param request Запрос
     * @param fallback Фраза при сбое
     * @returns Тело или null
     */
    const apply = async (request: () => Promise<Response>, fallback: string): Promise<unknown> => {
        setBusy(true);
        setError(null);
        try {
            const response = await request();
            if (!response.ok) {
                setError(await readRentError(response, fallback));
                return null;
            }
            return await response.json();
        } catch (err) {
            console.error(err);
            setError(fallback);
            return null;
        } finally {
            setBusy(false);
        }
    };

    const saveRate = async () => {
        if (!ledger) {
            return;
        }
        const amountRubles = parseRubles(amount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        const effectiveMonth = ledger.rate
            ? (when === 'next' ? ledger.nextMonth : ledger.currentMonth)
            : (ledger.currentMonth < ledger.ledgerStart ? ledger.ledgerStart : ledger.currentMonth);
        const body = await apply(
            () => APISetRentRate({ amountRubles, effectiveMonth }),
            'Не удалось сохранить сумму',
        ) as SetRentRateResult | null;
        if (!body) {
            return;
        }
        setLedger(body.ledger);
        setAmount('');
        setSheet(null);
        setNotice(body.keptCharges > 0
            ? 'Месяцы, где уже есть платёж или списание, остались при прежней сумме.'
            : 'Сумма сохранена.');
    };

    const saveTarget = async () => {
        if (!ledger) {
            return;
        }
        const amountRubles = parseRubles(targetAmount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        const effectiveMonth = ledger.target
            ? (targetWhen === 'next' ? ledger.nextMonth : ledger.currentMonth)
            : (ledger.currentMonth < ledger.ledgerStart ? ledger.ledgerStart : ledger.currentMonth);
        const body = await apply(
            () => APISetRentTarget({ amountRubles, effectiveMonth }),
            'Не удалось сохранить цель',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setTargetAmount('');
        setSheet(null);
        setNotice('Цель аренды студии сохранена.');
    };

    const addPerson = async () => {
        if (!candidateId) {
            return;
        }
        const waive = waiveOnAdd;
        const body = await apply(
            () => APIAddRentContributor({ userId: candidateId, waiveCurrentMonth: waive }),
            'Не удалось добавить человека',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setCandidateId('');
        setWaiveOnAdd(false);
        setSheet(null);
        setNotice(waive
            ? 'Человек добавлен, текущий месяц списан.'
            : 'Человек добавлен. Текущий месяц включён.');
    };

    const markPaid = async (person: RentContributorView, month: RentMonthView) => {
        const body = await apply(
            () => APIRecordRentPayment(person.userId, month.month, month.outstanding),
            'Не удалось отметить оплату',
        ) as RentAdminResponse | null;
        if (body) {
            setLedger(body);
            setNotice(`${person.displayName}: ${formatRentMonthTitle(month.month)} оплачен.`);
        }
    };

    const submitPartial = async () => {
        if (!dialog || dialog.kind !== 'partial') {
            return;
        }
        const amountRubles = parseRubles(partialAmount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        if (amountRubles > dialog.outstanding) {
            setError('Сумма больше остатка');
            return;
        }
        const body = await apply(
            () => APIRecordRentPayment(dialog.userId, dialog.month, amountRubles),
            'Не удалось записать платёж',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setPartialAmount('');
        setNotice('Платёж записан.');
    };

    const submitWaive = async () => {
        if (!dialog || dialog.kind !== 'waive') {
            return;
        }
        const body = await apply(
            () => APIWaiveRentMonth(dialog.userId, dialog.month),
            'Не удалось списать месяц',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice('Месяц списан. Уже принятые деньги остаются в истории.');
    };

    const submitRemove = async (eraseHistory: boolean) => {
        if (!dialog || dialog.kind !== 'remove') {
            return;
        }
        const body = await apply(
            () => APIRemoveRentContributor(dialog.userId, { eraseHistory }),
            'Не удалось убрать человека',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setSheet(null);
        setNotice(eraseHistory
            ? 'Человек убран из списка, его начисления и платежи удалены.'
            : 'Новые месяцы этому человеку не откроются. Уже открытый месяц на месте.');
    };

    const submitDeletePayment = async () => {
        if (!dialog || dialog.kind !== 'deletePayment') {
            return;
        }
        const body = await apply(
            () => (dialog.source === 'income'
                ? APIDeleteRentIncome(dialog.paymentId)
                : APIDeleteRentPayment(dialog.userId ?? '', dialog.month, dialog.paymentId)),
            'Не удалось удалить платёж',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice(dialog.source === 'income'
            ? 'Платёж удалён.'
            : 'Платёж удалён. Остаток пересчитан.');
    };

    const submitMovement = async () => {
        if (!ledger) {
            return;
        }
        const amountRubles = parseRubles(paymentAmount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        const month = monthCursor ?? ledger.currentMonth;
        const note = paymentNote.trim();
        const paidOn = paymentDate.trim();
        const payload = {
            month,
            amountRubles,
            ...(note ? { note } : {}),
            ...(paidOn ? { paidOn } : {}),
        };
        let request: () => Promise<Response>;
        if (payerChoice === 'other') {
            const name = payerName.trim();
            if (!name) {
                setError('Укажите, кто заплатил');
                return;
            }
            request = () => APIRecordRentMovement({ ...payload, payerName: name });
        } else if (payerChoice) {
            request = () => APIRecordRentMovement({ ...payload, userId: payerChoice });
        } else {
            setError('Укажите, кто заплатил');
            return;
        }
        const body = await apply(request, 'Не удалось записать платёж') as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setPayerChoice('');
        setPayerName('');
        setPaymentAmount('');
        setPaymentDate('');
        setPaymentNote('');
        setSheet(null);
        setNotice('Платёж записан.');
    };

    const submitDeleteMonth = async () => {
        if (!dialog || dialog.kind !== 'deleteMonth') {
            return;
        }
        const body = await apply(
            () => APIDeleteRentMonth(dialog.userId, dialog.month),
            'Не удалось удалить месяц',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice('Месяц удалён и сам не откроется снова.');
    };

    const submitReset = async () => {
        const body = await apply(
            () => APIResetRentLedger(),
            'Не удалось очистить журнал',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice('Журнал очищен. Доля каждого и цель аренды студии на месте.');
    };

    const activeIds = new Set(
        (ledger?.contributors ?? []).filter((person) => person.active).map((person) => person.userId),
    );
    const candidates = users.filter((person) => person._id && !activeIds.has(person._id));
    const payers = users
        .filter((person) => person._id)
        .slice()
        .sort((left, right) => rentDisplayName(left).localeCompare(rentDisplayName(right), 'ru'));
    const viewedMonth = monthCursor ?? ledger?.currentMonth ?? '';
    const monthFloor = ledger
        ? (ledger.currentMonth < ledger.ledgerStart ? ledger.currentMonth : ledger.ledgerStart)
        : '';
    const monthCeiling = ledger
        ? [
            ledger.nextMonth,
            ledger.currentMonth,
            ...(ledger.payments ?? []).map((payment) => payment.month),
            ...ledger.targets.map((target) => target.effectiveMonth),
        ].reduce((max, month) => (month > max ? month : max), ledger.currentMonth)
        : '';
    const summary = ledger && viewedMonth
        ? summarizeRentMonth(
            viewedMonth,
            ledger.contributors.flatMap((person) => person.months),
            applicableRentRate(ledger.targets, viewedMonth)?.amountRubles ?? null,
            (ledger.payments ?? []).filter((payment) => payment.source === 'income'),
        )
        : null;
    const monthPayments = (ledger?.payments ?? []).filter((payment) => payment.month === viewedMonth);
    const previousMonth = viewedMonth ? shiftRentMonth(viewedMonth, -1) : null;
    const followingMonth = viewedMonth ? shiftRentMonth(viewedMonth, 1) : null;

    const askDeletePayment = (payment: RentPaymentLogEntry) => {
        setDialog({
            kind: 'deletePayment',
            source: payment.source,
            userId: payment.userId,
            month: payment.month,
            paymentId: payment.id,
            amount: payment.amountRubles,
            name: payment.payerName,
        });
    };

    return (
        <div className={css.page}>
            <AppHeader title="Аренда" backTo="/admin" backLabel="К разделам" />
            <div className={css.shell}>
                <div className={css.intro}>
                    <p className={ui.lead}>Деньги за аренду студии за выбранный месяц.</p>
                    <p className={css.caption}>
                        Часы репетиций на сумму не влияют. Оплата здесь только отмечается.
                    </p>
                </div>
                {error ? <p className={ui.error} role="alert">{error}</p> : null}
                {notice ? <p className={ui.lead}>{notice}</p> : null}
                {loading && !ledger ? <p className={ui.lead}>Загрузка…</p> : null}
                {ledger && summary ? (
                    <>
                        <section className={css.summary} aria-label="Итоги месяца">
                            <div className={css.monthNav}>
                                <button
                                    type="button"
                                    className={ui.secondary}
                                    aria-label="Предыдущий месяц"
                                    disabled={busy || !previousMonth || previousMonth < monthFloor}
                                    onClick={() => previousMonth && setMonthCursor(previousMonth)}
                                >
                                    ‹
                                </button>
                                <h2 className={css.viewTitle}>{formatRentMonthTitle(summary.month)}</h2>
                                <button
                                    type="button"
                                    className={ui.secondary}
                                    aria-label="Следующий месяц"
                                    disabled={busy || !followingMonth || followingMonth > monthCeiling}
                                    onClick={() => followingMonth && setMonthCursor(followingMonth)}
                                >
                                    ›
                                </button>
                            </div>
                            <GoalCard summary={summary} />
                            <ShareFigures summary={summary} />
                            <ShareList
                                contributors={ledger.contributors}
                                viewedMonth={viewedMonth}
                                onOpen={(userId) => setSheet({ kind: 'person', userId })}
                            />
                            {ledger.contributors.length === 0 ? (
                                <p className={ui.lead}>В списке пока никого. Доля никому не начисляется.</p>
                            ) : null}
                        </section>

                        <div className={css.toolGroups}>
                            <div className={css.tools}>
                                <button
                                    type="button"
                                    className={css.tool}
                                    onClick={() => setSheet({ kind: 'payments' })}
                                >
                                    <ListIcon className={css.toolIcon} />
                                    Платежи
                                    {monthPayments.length > 0 ? (
                                        <span className={css.toolCount}>{monthPayments.length}</span>
                                    ) : null}
                                </button>
                                <button
                                    type="button"
                                    className={css.tool}
                                    onClick={() => setSheet({ kind: 'mark' })}
                                >
                                    <PlusIcon className={css.toolIcon} />
                                    Отметить платёж
                                </button>
                            </div>
                            <div className={css.tools}>
                                <button
                                    type="button"
                                    className={css.tool}
                                    onClick={() => setSheet({ kind: 'rate' })}
                                >
                                    <SplitIcon className={css.toolIcon} />
                                    Доля каждого
                                </button>
                                <button
                                    type="button"
                                    className={css.tool}
                                    onClick={() => setSheet({ kind: 'target' })}
                                >
                                    <TargetIcon className={css.toolIcon} />
                                    Аренда студии целиком
                                </button>
                                <button
                                    type="button"
                                    className={css.tool}
                                    onClick={() => setSheet({ kind: 'roster' })}
                                >
                                    <PeopleIcon className={css.toolIcon} />
                                    Кто делит долю
                                </button>
                                <button
                                    type="button"
                                    className={`${css.tool} ${css.toolDanger}`}
                                    disabled={busy}
                                    onClick={() => setDialog({ kind: 'reset' })}
                                >
                                    <TrashIcon className={css.toolIcon} />
                                    Очистить журнал
                                </button>
                            </div>
                        </div>

                        <ModalPopup
                            isOpen={sheet?.kind === 'payments' && dialog == null}
                            onClose={() => setSheet(null)}
                            title="Платежи"
                            titleId="rent-payments-title"
                        >
                        <section className={css.sheetSection} aria-label="Платежи">
                            <p className={ui.lead}>
                                За {formatRentMonthTitle(viewedMonth).toLowerCase()}.
                                Если доля за этот месяц ещё открыта, платёж закроет её.
                                Иначе сумма просто входит в приход месяца.
                            </p>
                            {monthPayments.length === 0 ? (
                                <p className={ui.lead}>За этот месяц платежей нет.</p>
                            ) : (
                                <ul className={css.ledger}>
                                    {monthPayments.map((payment) => (
                                        <li key={`${payment.source}-${payment.id}`} className={css.ledgerRow}>
                                            <div className={css.ledgerMain}>
                                                <p className={css.logMeta}>
                                                    {payment.payerName}
                                                    {' · '}
                                                    {formatPaidOn(payment.paidOn)}
                                                    {' · '}
                                                    {formatRentMonthTitle(payment.month)}
                                                </p>
                                                {payment.note ? <p className={css.logMeta}>{payment.note}</p> : null}
                                            </div>
                                            <div className={css.ledgerSide}>
                                                <p className={css.ledgerAmount}>{formatRubles(payment.amountRubles)}</p>
                                                <button
                                                    type="button"
                                                    className={ui.secondary}
                                                    disabled={busy}
                                                    aria-label={`Удалить платёж ${formatRubles(payment.amountRubles)}, ${payment.payerName}`}
                                                    onClick={() => askDeletePayment(payment)}
                                                >
                                                    Удалить
                                                </button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                        </ModalPopup>

                        <ModalPopup
                            isOpen={sheet?.kind === 'mark' && dialog == null}
                            onClose={() => setSheet(null)}
                            title="Отметить платёж"
                            titleId="rent-mark-title"
                        >
                        <section className={css.sheetSection} aria-label="Отметить платёж">
                            <form
                                className={ui.stack}
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void submitMovement();
                                }}
                            >
                                <label className={ui.label}>
                                    Кто заплатил
                                    <select
                                        className={ui.field}
                                        aria-label="Кто заплатил"
                                        value={payerChoice}
                                        onChange={(event) => setPayerChoice(event.target.value)}
                                    >
                                        <option value="">Выберите человека</option>
                                        {payers.map((person) => (
                                            <option key={person._id} value={person._id}>
                                                {rentDisplayName(person)}
                                            </option>
                                        ))}
                                        <option value="other">Нет в списке</option>
                                    </select>
                                </label>
                                {payerChoice === 'other' ? (
                                    <label className={ui.label}>
                                        Имя
                                        <input
                                            className={ui.field}
                                            aria-label="Имя"
                                            autoComplete="off"
                                            maxLength={200}
                                            value={payerName}
                                            onChange={(event) => setPayerName(event.target.value)}
                                        />
                                    </label>
                                ) : null}
                                <label className={ui.label}>
                                    Сумма, ₽
                                    <input
                                        className={ui.field}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        aria-label="Сумма платежа, рубли"
                                        value={paymentAmount}
                                        onChange={(event) => setPaymentAmount(event.target.value)}
                                    />
                                </label>
                                <label className={ui.label}>
                                    Дата платежа
                                    <input
                                        className={ui.field}
                                        type="date"
                                        aria-label="Дата платежа"
                                        value={paymentDate}
                                        onChange={(event) => setPaymentDate(event.target.value)}
                                    />
                                </label>
                                <label className={ui.label}>
                                    Заметка
                                    <input
                                        className={ui.field}
                                        aria-label="Заметка"
                                        autoComplete="off"
                                        maxLength={500}
                                        value={paymentNote}
                                        onChange={(event) => setPaymentNote(event.target.value)}
                                    />
                                </label>
                                <p className={css.due}>Пустая дата — сегодня. Сумму подставлять не нужно.</p>
                                <div className={ui.actions}>
                                    <button type="submit" className={ui.primary} disabled={busy}>
                                        Записать платёж
                                    </button>
                                </div>
                            </form>
                        </section>
                        </ModalPopup>

                        <ModalPopup
                            isOpen={sheet?.kind === 'rate' && dialog == null}
                            onClose={() => setSheet(null)}
                            title="Доля каждого"
                            titleId="rent-rate-title"
                        >
                        <section className={css.sheetSection} aria-label="Доля каждого">
                            <p className={ui.lead}>
                                Одинаковая сумма с каждого человека в списке.
                                Начисления {formatRentMonthFrom(ledger.ledgerStart)}. Более ранние месяцы не создаются.
                                Значение по умолчанию не подставляем.
                            </p>
                            {ledger.rate ? (
                                <p className={css.totals}>
                                    Сейчас {formatRubles(ledger.rate.amountRubles)} с человека, {formatRentMonthFrom(ledger.rate.effectiveMonth)}
                                </p>
                            ) : (
                                <p className={ui.lead}>Сумма ещё не задана. Пока её нет, начислений нет.</p>
                            )}
                            {ledger.rates.length > 0 ? (
                                <ul className={css.rates}>
                                    {ledger.rates.map((rate) => (
                                        <li key={rate.effectiveMonth}>
                                            {formatRentMonthFrom(rate.effectiveMonth)} — {formatRubles(rate.amountRubles)}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                            <form
                                className={ui.stack}
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void saveRate();
                                }}
                            >
                                <label className={ui.label}>
                                    Новая сумма, ₽
                                    <input
                                        className={ui.field}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        value={amount}
                                        onChange={(event) => setAmount(event.target.value)}
                                        aria-label="Сумма в месяц, рубли"
                                    />
                                </label>
                                {ledger.rate ? (
                                    <fieldset className={css.choice}>
                                        <label>
                                            <input
                                                type="radio"
                                                name="rent-when"
                                                checked={when === 'current'}
                                                onChange={() => setWhen('current')}
                                            />
                                            С этого месяца
                                        </label>
                                        <label>
                                            <input
                                                type="radio"
                                                name="rent-when"
                                                checked={when === 'next'}
                                                onChange={() => setWhen('next')}
                                            />
                                            Со следующего месяца
                                        </label>
                                    </fieldset>
                                ) : null}
                                <div className={ui.actions}>
                                    <button type="submit" className={ui.primary} disabled={busy}>
                                        Сохранить
                                    </button>
                                </div>
                            </form>
                        </section>
                        </ModalPopup>

                        <ModalPopup
                            isOpen={sheet?.kind === 'target' && dialog == null}
                            onClose={() => setSheet(null)}
                            title="Аренда студии целиком"
                            titleId="rent-target-title"
                        >
                        <section className={css.sheetSection} aria-label="Аренда студии целиком">
                            <p className={ui.lead}>
                                Сумма, которую взносы должны закрыть. Она может отличаться от доли каждого.
                                Значение по умолчанию не подставляем. Прошлый месяц хранит свою цель.
                            </p>
                            {ledger.target ? (
                                <p className={css.totals}>
                                    Сейчас {formatRubles(ledger.target.amountRubles)}, {formatRentMonthFrom(ledger.target.effectiveMonth)}
                                </p>
                            ) : (
                                <p className={ui.lead}>Цель ещё не задана.</p>
                            )}
                            {ledger.targets.length > 0 ? (
                                <ul className={css.rates}>
                                    {ledger.targets.map((target) => (
                                        <li key={target.effectiveMonth}>
                                            {formatRentMonthFrom(target.effectiveMonth)} — {formatRubles(target.amountRubles)}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                            <form
                                className={ui.stack}
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void saveTarget();
                                }}
                            >
                                <label className={ui.label}>
                                    Цель, ₽
                                    <input
                                        className={ui.field}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        value={targetAmount}
                                        onChange={(event) => setTargetAmount(event.target.value)}
                                        aria-label="Цель аренды студии, рубли"
                                    />
                                </label>
                                {ledger.target ? (
                                    <fieldset className={css.choice}>
                                        <label>
                                            <input
                                                type="radio"
                                                name="rent-target-when"
                                                checked={targetWhen === 'current'}
                                                onChange={() => setTargetWhen('current')}
                                            />
                                            С этого месяца
                                        </label>
                                        <label>
                                            <input
                                                type="radio"
                                                name="rent-target-when"
                                                checked={targetWhen === 'next'}
                                                onChange={() => setTargetWhen('next')}
                                            />
                                            Со следующего месяца
                                        </label>
                                    </fieldset>
                                ) : null}
                                <div className={ui.actions}>
                                    <button type="submit" className={ui.primary} disabled={busy}>
                                        Сохранить цель
                                    </button>
                                </div>
                            </form>
                        </section>
                        </ModalPopup>

                        <ModalPopup
                            isOpen={sheet?.kind === 'roster' && dialog == null}
                            onClose={() => setSheet(null)}
                            title="Кто делит долю"
                            titleId="rent-roster-title"
                        >
                        <section className={css.sheetSection} aria-label="Кто делит долю">
                            <p className={ui.lead}>
                                Одинаковая сумма с каждого в этом списке.
                                Остальные пользуются студией и долю не получают.
                                Их перевод записывается в журнале платежей и начислением не становится.
                                Новый человек получает текущий месяц, если его не списать.
                            </p>
                            {!ledger.rate ? (
                                <p className={ui.lead}>Сначала сохраните сумму.</p>
                            ) : (
                                <form
                                    className={ui.stack}
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        void addPerson();
                                    }}
                                >
                                    <label className={ui.label}>
                                        Добавить
                                        <select
                                            className={ui.field}
                                            aria-label="Кого добавить"
                                            value={candidateId}
                                            onChange={(event) => setCandidateId(event.target.value)}
                                        >
                                            <option value="">Выберите человека</option>
                                            {candidates.map((person) => (
                                                <option key={person._id} value={person._id}>
                                                    {rentDisplayName(person)}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className={css.check}>
                                        <input
                                            type="checkbox"
                                            checked={waiveOnAdd}
                                            onChange={(event) => setWaiveOnAdd(event.target.checked)}
                                        />
                                        Списать текущий месяц
                                    </label>
                                    <div className={ui.actions}>
                                        <button type="submit" className={ui.primary} disabled={busy || !candidateId}>
                                            Добавить
                                        </button>
                                    </div>
                                </form>
                            )}
                        </section>
                        </ModalPopup>

                        <ModalPopup
                            isOpen={sheet?.kind === 'person' && dialog == null}
                            onClose={() => setSheet(null)}
                            title={sheet?.kind === 'person'
                                ? ledger.contributors.find((person) => person.userId === sheet.userId)?.displayName
                                : undefined}
                            titleId="rent-person-title"
                        >
                        {sheet?.kind === 'person' ? ledger.contributors.filter((person) => person.userId === sheet.userId).map((person) => (
                            <article key={person.userId} className={`${css.person} ${css.personInSheet}`} aria-label={person.displayName}>
                                <div className={css.personHead}>
                                    <div>
                                        {person.username ? <p className={css.handle}>@{person.username}</p> : null}
                                        {!person.active ? <p className={css.handle}>Больше не платит</p> : null}
                                        {person.deleted ? <p className={css.handle}>Пользователь удалён</p> : null}
                                    </div>
                                    <p className={css.figures}>остаток {formatRubles(person.outstanding)}</p>
                                </div>
                                {person.active ? (
                                    <div className={ui.actions}>
                                        <button
                                            type="button"
                                            className={ui.secondary}
                                            disabled={busy}
                                            onClick={() => setDialog({
                                                kind: 'remove',
                                                userId: person.userId,
                                                name: person.displayName,
                                            })}
                                        >
                                            Убрать из списка
                                        </button>
                                    </div>
                                ) : null}
                                {orderPersonMonths(person.months, viewedMonth).map((month) => (
                                    <div
                                        key={month.month}
                                        className={month.month === viewedMonth ? css.month : `${css.month} ${css.monthSecondary}`}
                                    >
                                        <div className={css.monthHead}>
                                            <h4 className={css.monthTitle}>{formatRentMonthTitle(month.month)}</h4>
                                            <span className={statusChipClass(month)}>
                                                {rentStatusText(month.status, month.overdue)}
                                            </span>
                                        </div>
                                        <p className={css.figures}>
                                            {formatRubles(month.amountDue)}
                                            {' · принято '}
                                            {formatRubles(month.paid)}
                                            {' · остаток '}
                                            {formatRubles(month.outstanding)}
                                        </p>
                                        <p className={css.due}>{formatRentDueLabel(month.month)}</p>
                                        {month.payments.length > 0 ? (
                                            <ul className={css.payments}>
                                                {month.payments.map((payment) => (
                                                    <li key={payment.id} className={css.payment}>
                                                        <span>
                                                            {formatRubles(payment.amountRubles)}
                                                            {' · '}
                                                            {formatPaidOn(payment.recordedAt)}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className={ui.secondary}
                                                            disabled={busy}
                                                            aria-label={`Удалить платёж ${formatRubles(payment.amountRubles)}`}
                                                            onClick={() => setDialog({
                                                                kind: 'deletePayment',
                                                                source: 'charge',
                                                                userId: person.userId,
                                                                month: month.month,
                                                                paymentId: payment.id,
                                                                amount: payment.amountRubles,
                                                                name: person.displayName,
                                                            })}
                                                        >
                                                            Удалить платёж
                                                        </button>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : null}
                                        <div className={ui.actions}>
                                            {month.outstanding > 0 ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        className={ui.primary}
                                                        disabled={busy}
                                                        onClick={() => void markPaid(person, month)}
                                                    >
                                                        Оплачено
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={ui.secondary}
                                                        disabled={busy}
                                                        onClick={() => {
                                                            setPartialAmount('');
                                                            setDialog({
                                                                kind: 'partial',
                                                                userId: person.userId,
                                                                month: month.month,
                                                                outstanding: month.outstanding,
                                                                name: person.displayName,
                                                            });
                                                        }}
                                                    >
                                                        Частично
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={ui.secondary}
                                                        disabled={busy}
                                                        onClick={() => setDialog({
                                                            kind: 'waive',
                                                            userId: person.userId,
                                                            month: month.month,
                                                            name: person.displayName,
                                                            title: formatRentMonthTitle(month.month),
                                                        })}
                                                    >
                                                        Списать
                                                    </button>
                                                </>
                                            ) : null}
                                            <button
                                                type="button"
                                                className={ui.danger}
                                                disabled={busy}
                                                aria-label={`Удалить ${formatRentMonthTitle(month.month)}, ${person.displayName}`}
                                                onClick={() => setDialog({
                                                    kind: 'deleteMonth',
                                                    userId: person.userId,
                                                    month: month.month,
                                                    name: person.displayName,
                                                    title: formatRentMonthTitle(month.month),
                                                })}
                                            >
                                                Удалить месяц
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </article>
                        )) : null}
                        </ModalPopup>
                    </>
                ) : null}
            </div>

            <ModalPopup
                isOpen={dialog?.kind === 'partial'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'partial' ? `Платёж от ${dialog.name}` : undefined}
            >
                {dialog?.kind === 'partial' ? (
                    <form
                        className={ui.stack}
                        onSubmit={(event) => {
                            event.preventDefault();
                            void submitPartial();
                        }}
                    >
                        <p className={ui.lead}>Не больше {formatRubles(dialog.outstanding)}.</p>
                        <label className={ui.label}>
                            Сколько приняли, ₽
                            <input
                                className={ui.field}
                                inputMode="numeric"
                                autoComplete="off"
                                value={partialAmount}
                                onChange={(event) => setPartialAmount(event.target.value)}
                            />
                        </label>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="submit" className={ui.primary} disabled={busy}>
                                Записать
                            </button>
                        </div>
                    </form>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'waive'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'waive' ? `Списать ${dialog.title}?` : undefined}
            >
                {dialog?.kind === 'waive' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            Остаток {dialog.name} больше не числится. Уже принятые деньги остаются в истории.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.primary} disabled={busy} onClick={() => void submitWaive()}>
                                Списать месяц
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'remove'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'remove' ? `Убрать ${dialog.name} из аренды?` : undefined}
            >
                {dialog?.kind === 'remove' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            Новые месяцы не начисляются.
                            «Оставить историю» сохраняет уже открытые месяцы.
                            «Стереть историю» удаляет начисления, платежи и списания, и они сами не возвращаются.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.secondary} disabled={busy} onClick={() => void submitRemove(false)}>
                                Оставить историю
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitRemove(true)}>
                                Стереть историю
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'deletePayment'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'deletePayment' ? `Удалить платёж ${formatRubles(dialog.amount)}?` : undefined}
            >
                {dialog?.kind === 'deletePayment' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            {dialog.source === 'income'
                                ? `Платёж ${dialog.name} будет удалён. В сумму месяца он больше не входит.`
                                : `Платёж ${dialog.name} будет удалён. Остаток и статус месяца пересчитаются.`}
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitDeletePayment()}>
                                Удалить платёж
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'deleteMonth'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'deleteMonth' ? `Удалить ${dialog.title}?` : undefined}
            >
                {dialog?.kind === 'deleteMonth' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            {dialog.title} {dialog.name} исчезнет вместе с платежами и списанием.
                            Этот месяц сам снова не откроется, даже если человек остаётся в списке.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitDeleteMonth()}>
                                Да, удалить
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'reset'}
                onClose={() => setDialog(null)}
                title="Очистить журнал?"
            >
                {dialog?.kind === 'reset' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            Начисления, все платежи — и от тех, кого нет в списке, —
                            списания и список платящих будут удалены.
                            Доля каждого и цель аренды студии останутся. Вернуть удалённое нельзя.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitReset()}>
                                Да, очистить
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>
        </div>
    );
};
