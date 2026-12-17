/**
 * @file Цели студии и общий котёл платежей.
 * На странице прогресс целей месяца.
 * Журнал, платёж, цели, участники и добавление человека открываются окном.
 * Онлайн-оплаты нет.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import {
    ChevronRightIcon,
    ListIcon,
    PeopleIcon,
    PlusIcon,
    TargetIcon,
    TrashIcon,
} from '@/components/Icons/Icons.tsx';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { UserCard } from '@/components/UserCard/UserCard.tsx';
import { APIGetUsers } from '@/api/user.api.ts';
import {
    APIAddRentContributor,
    APICreateRentGoal,
    APIDeleteRentGoal,
    APIDeleteRentIncome,
    APIDeleteRentPayment,
    APIGetRentAdmin,
    APIRecordRentMovement,
    APIRemoveRentContributor,
    APIResetRentLedger,
    APIUpdateRentGoal,
    readRentError,
} from '@/api/rent.api.ts';
import { retryOnceIfUnauthorized } from '@/api/retryUnauthorized.ts';
import type { IUser } from '@/types/user.types.ts';
import ui from '@/theme/ui.module.css';
import css from './AdminRentPage.module.css';
import {
    RENT_MAX_RUBLES,
    allocateRentMonth,
    formatRentIncome,
    formatRentMonthFrom,
    formatRentMonthTitle,
    formatRentShortfall,
    formatRubles,
    rentDisplayName,
    rentGoalKindText,
    shiftRentMonth,
    type RentAdminResponse,
    type RentGoalKind,
    type RentGoalProgress,
    type RentGoalView,
    type RentParticipantView,
    type RentPaymentLogEntry,
} from '../../../shared/rentLedger.ts';

/** Окно с журналом, формой или карточкой человека. */
type RentSheet =
    | { kind: 'payments' }
    | { kind: 'mark' }
    | { kind: 'goals' }
    | { kind: 'participants' }
    | { kind: 'roster' }
    | { kind: 'person'; userId: string }
    | null;

/** Подтверждение поверх страницы. */
type RentDialog =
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
    | { kind: 'deleteGoal'; goalId: string; title: string }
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
 * Месяц для новой суммы: не раньше декабря 2026.
 * @param when С этого месяца или со следующего
 * @param ledger Журнал
 * @returns Ключ YYYY-MM
 */
const monthChoice = (when: 'current' | 'next', ledger: RentAdminResponse): string => {
    const current = ledger.currentMonth < ledger.ledgerStart
        ? ledger.ledgerStart
        : ledger.currentMonth;
    if (when === 'current') {
        return current;
    }
    return ledger.nextMonth < current ? current : ledger.nextMonth;
};

/**
 * Полоска одной цели: сколько котёл уже закрыл.
 * @param props.goal Прогресс месяца
 * @returns Карточка
 */
const GoalCard: React.FC<{ goal: RentGoalProgress }> = ({ goal }) => {
    const percent = Math.max(0, Math.min(100, (goal.coveredRubles / goal.amountRubles) * 100));
    const remain = goal.remainingRubles === 0
        ? 'закрыта'
        : `ещё ${formatRubles(goal.remainingRubles)}`;
    return (
        <div className={css.goal}>
            <div className={css.goalHead}>
                <TargetIcon className={css.figureIcon} />
                <div className={css.goalCopy}>
                    <p className={css.goalTitle}>{goal.title}</p>
                    <p className={css.goalKind}>{rentGoalKindText(goal)}</p>
                    <p className={css.goalMain}>
                        {formatRubles(goal.coveredRubles)}
                        {' из '}
                        {formatRubles(goal.amountRubles)}
                    </p>
                </div>
            </div>
            <div
                className={css.track}
                role="progressbar"
                aria-label={goal.title}
                aria-valuemin={0}
                aria-valuemax={goal.amountRubles}
                aria-valuenow={goal.coveredRubles}
                aria-valuetext={remain}
            >
                <div className={css.fill} style={{ width: `${percent}%` }} />
            </div>
            <p className={css.goalRemain}>{remain}</p>
        </div>
    );
};

/**
 * Карточка участника из журнала и, если человек ещё в студии, из списка пользователей.
 * Username журнала дополняет пустое поле списка. Роль показывается только из списка.
 * @param person Участник журнала
 * @param users Люди студии
 * @returns Человек для общей карточки и признак известной роли
 */
const participantCard = (
    person: RentParticipantView,
    users: IUser[],
): { person: IUser; showRole: boolean } => {
    const account = users.find((candidate) => candidate._id === person.userId);
    if (!account) {
        return {
            showRole: false,
            person: {
                _id: person.userId,
                first_name: person.displayName,
                username: person.username ?? undefined,
                role: 'user',
            },
        };
    }
    return {
        showRole: true,
        person: {
            ...account,
            username: account.username || person.username || undefined,
        },
    };
};

/**
 * Участники просматриваемого списка. Сумм на строке нет.
 * Строка — та же карточка, что на /admin/users.
 * @param props.contributors Активные участники
 * @param props.users Люди студии, чтобы показать роль и аватар
 * @param props.onOpen Открыть карточку человека
 * @returns Список или пустая фраза
 */
const ParticipantList: React.FC<{
    contributors: RentAdminResponse['contributors'];
    users: IUser[];
    onOpen: (userId: string) => void;
}> = ({ contributors, users, onOpen }) => {
    const people = contributors.filter((person) => person.active);
    if (people.length === 0) {
        return <p className={ui.lead}>В списке участников пока никого.</p>;
    }
    return (
        <div className={css.participantCards}>
            {people.map((person) => {
                const card = participantCard(person, users);
                return (
                    <UserCard
                        key={person.userId}
                        person={card.person}
                        showRole={card.showRole}
                        note={person.deleted ? 'Пользователь удалён' : undefined}
                        trailing={<ChevronRightIcon className={css.chevron} />}
                        onOpen={() => onOpen(person.userId)}
                    />
                );
            })}
        </div>
    );
};

/**
 * Новая сумма постоянной цели с этого месяца или со следующего.
 * @param props.busy Идёт сохранение
 * @param props.showWhen Есть выбор месяца
 * @param props.onSave Сумма и выбранный месяц
 * @returns Форма
 */
const GoalAmountEditor: React.FC<{
    busy: boolean;
    showWhen: boolean;
    radioName: string;
    onInvalid: () => void;
    onSave: (amountRubles: number, when: 'current' | 'next') => void;
}> = ({ busy, showWhen, radioName, onInvalid, onSave }) => {
    const [amount, setAmount] = useState('');
    const [when, setWhen] = useState<'current' | 'next'>(showWhen ? 'next' : 'current');
    return (
        <form
            className={ui.stack}
            onSubmit={(event) => {
                event.preventDefault();
                const amountRubles = parseRubles(amount);
                if (amountRubles == null) {
                    onInvalid();
                    return;
                }
                onSave(amountRubles, when);
            }}
        >
            <label className={ui.label}>
                Новая сумма, ₽
                <input
                    className={ui.field}
                    inputMode="numeric"
                    autoComplete="off"
                    aria-label="Новая сумма цели, рубли"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                />
            </label>
            {showWhen ? (
                <fieldset className={css.choice}>
                    <label>
                        <input
                            type="radio"
                            name={radioName}
                            checked={when === 'current'}
                            onChange={() => setWhen('current')}
                        />
                        С этого месяца
                    </label>
                    <label>
                        <input
                            type="radio"
                            name={radioName}
                            checked={when === 'next'}
                            onChange={() => setWhen('next')}
                        />
                        Со следующего месяца
                    </label>
                </fieldset>
            ) : null}
            <div className={ui.actions}>
                <button type="submit" className={ui.primary} disabled={busy}>
                    Сохранить сумму
                </button>
            </div>
        </form>
    );
};

/**
 * Остановка цели с этого месяца или со следующего.
 * @param props.busy Идёт сохранение
 * @param props.onStop Выбранный месяц
 * @returns Форма
 */
const GoalStopControl: React.FC<{
    busy: boolean;
    radioName: string;
    onStop: (when: 'current' | 'next') => void;
}> = ({ busy, radioName, onStop }) => {
    const [when, setWhen] = useState<'current' | 'next'>('next');
    return (
        <form
            className={ui.stack}
            onSubmit={(event) => {
                event.preventDefault();
                onStop(when);
            }}
        >
            <fieldset className={css.choice}>
                <label>
                    <input
                        type="radio"
                        name={radioName}
                        checked={when === 'current'}
                        onChange={() => setWhen('current')}
                    />
                    С этого месяца
                </label>
                <label>
                    <input
                        type="radio"
                        name={radioName}
                        checked={when === 'next'}
                        onChange={() => setWhen('next')}
                    />
                    Со следующего месяца
                </label>
            </fieldset>
            <div className={ui.actions}>
                <button type="submit" className={ui.secondary} disabled={busy}>
                    Остановить
                </button>
            </div>
        </form>
    );
};

/**
 * Новая цель: название, сумма, постоянная или разовая.
 * @param props.ledger Журнал, чтобы понять, есть ли уже аренда
 * @param props.busy Идёт сохранение
 * @param props.onCreate Параметры цели
 * @returns Форма
 */
const CreateGoalForm: React.FC<{
    hasMain: boolean;
    busy: boolean;
    showWhen: boolean;
    onInvalid: () => void;
    onCreate: (body: {
        title: string;
        amountRubles: number;
        kind: RentGoalKind;
        when: 'current' | 'next';
        main: boolean;
    }) => void;
}> = ({ hasMain, busy, showWhen, onInvalid, onCreate }) => {
    const [title, setTitle] = useState('');
    const [amount, setAmount] = useState('');
    const [kind, setKind] = useState<RentGoalKind>(hasMain ? 'oneoff' : 'permanent');
    const [when, setWhen] = useState<'current' | 'next'>('current');
    const [main, setMain] = useState(!hasMain);
    return (
        <form
            className={ui.stack}
            onSubmit={(event) => {
                event.preventDefault();
                const amountRubles = parseRubles(amount);
                const name = title.trim();
                if (!name || amountRubles == null) {
                    onInvalid();
                    return;
                }
                onCreate({
                    title: name,
                    amountRubles,
                    kind,
                    when,
                    main: !hasMain && main && kind === 'permanent',
                });
            }}
        >
            <label className={ui.label}>
                Название
                <input
                    className={ui.field}
                    aria-label="Название цели"
                    autoComplete="off"
                    maxLength={80}
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                />
            </label>
            <label className={ui.label}>
                Сумма, ₽
                <input
                    className={ui.field}
                    inputMode="numeric"
                    autoComplete="off"
                    aria-label="Сумма цели, рубли"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                />
            </label>
            <fieldset className={css.choice}>
                <label>
                    <input
                        type="radio"
                        name="rent-goal-kind"
                        checked={kind === 'permanent'}
                        onChange={() => setKind('permanent')}
                    />
                    Постоянная
                </label>
                <label>
                    <input
                        type="radio"
                        name="rent-goal-kind"
                        checked={kind === 'oneoff'}
                        onChange={() => {
                            setKind('oneoff');
                            setMain(false);
                        }}
                    />
                    Разовая
                </label>
            </fieldset>
            {showWhen ? (
                <fieldset className={css.choice}>
                    <label>
                        <input
                            type="radio"
                            name="rent-open-when"
                            checked={when === 'current'}
                            onChange={() => setWhen('current')}
                        />
                        С этого месяца
                    </label>
                    <label>
                        <input
                            type="radio"
                            name="rent-open-when"
                            checked={when === 'next'}
                            onChange={() => setWhen('next')}
                        />
                        Со следующего месяца
                    </label>
                </fieldset>
            ) : null}
            {!hasMain && kind === 'permanent' ? (
                <label className={css.check}>
                    <input
                        type="checkbox"
                        checked={main}
                        onChange={(event) => setMain(event.target.checked)}
                    />
                    Это аренда
                </label>
            ) : null}
            <div className={ui.actions}>
                <button type="submit" className={ui.primary} disabled={busy}>
                    Добавить цель
                </button>
            </div>
        </form>
    );
};

/**
 * Одна цель в окне правки: история суммы и действия.
 * @param props.goal Цель
 * @param props.ledger Журнал
 * @param props.busy Идёт сохранение
 * @param props.onAmount Новая сумма
 * @param props.onStop Остановить
 * @param props.onDelete Удалить, если прошлый месяц её ещё не хранит
 * @returns Блок цели
 */
const GoalEditor: React.FC<{
    goal: RentGoalView;
    currentMonth: string;
    busy: boolean;
    showWhen: boolean;
    onAmount: (amountRubles: number, when: 'current' | 'next') => void;
    onInvalid: () => void;
    onStop: (when: 'current' | 'next') => void;
    onDelete: () => void;
}> = ({ goal, currentMonth, busy, showWhen, onAmount, onInvalid, onStop, onDelete }) => {
    const running = goal.retiredMonth == null || goal.retiredMonth > currentMonth;
    const canDelete = !goal.main && goal.openedMonth >= currentMonth;
    const canStop = !goal.main && goal.openedMonth < currentMonth && running;
    return (
        <section className={css.goalEdit} aria-label={goal.title}>
            <p className={css.goalTitle}>
                {goal.title}
                {' · '}
                {rentGoalKindText(goal)}
            </p>
            <ul className={css.rates}>
                {goal.amounts.map((point) => (
                    <li key={point.effectiveMonth}>
                        {formatRentMonthFrom(point.effectiveMonth)}
                        {' — '}
                        {formatRubles(point.amountRubles)}
                    </li>
                ))}
            </ul>
            {goal.retiredMonth ? (
                <p className={css.figures}>
                    Не учитывается {formatRentMonthFrom(goal.retiredMonth)}
                </p>
            ) : null}
            {goal.kind === 'permanent' && running ? (
                <GoalAmountEditor
                    busy={busy}
                    showWhen={showWhen}
                    radioName={`rent-amount-${goal.id}`}
                    onInvalid={onInvalid}
                    onSave={onAmount}
                />
            ) : null}
            {canStop ? (
                <GoalStopControl busy={busy} radioName={`rent-stop-${goal.id}`} onStop={onStop} />
            ) : null}
            {canDelete ? (
                <div className={ui.actions}>
                    <button type="button" className={ui.danger} disabled={busy} onClick={onDelete}>
                        Удалить цель
                    </button>
                </div>
            ) : null}
        </section>
    );
};

/**
 * Журнал студии для admin и super_admin.
 * @returns Страница /admin/rent
 */
export const AdminRentPage: React.FC = () => {
    const [ledger, setLedger] = useState<RentAdminResponse | null>(null);
    const [users, setUsers] = useState<IUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [candidateId, setCandidateId] = useState('');
    const [busy, setBusy] = useState(false);
    const [dialog, setDialog] = useState<RentDialog>(null);
    const [sheet, setSheet] = useState<RentSheet>(null);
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

    const saveGoalAmount = async (goal: RentGoalView, amountRubles: number, when: 'current' | 'next') => {
        if (!ledger) {
            return;
        }
        if (!Number.isInteger(amountRubles)) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        const body = await apply(
            () => APIUpdateRentGoal(goal.id, {
                amountRubles,
                effectiveMonth: monthChoice(when, ledger),
            }),
            'Не удалось сохранить сумму',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setNotice('Сумма сохранена.');
    };

    const createGoal = async (input: {
        title: string;
        amountRubles: number;
        kind: RentGoalKind;
        when: 'current' | 'next';
        main: boolean;
    }) => {
        if (!ledger) {
            return;
        }
        const body = await apply(
            () => APICreateRentGoal({
                title: input.title,
                amountRubles: input.amountRubles,
                kind: input.kind,
                openedMonth: monthChoice(input.when, ledger),
                ...(input.main ? { main: true } : {}),
            }),
            'Не удалось добавить цель',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setSheet(null);
        setNotice('Цель добавлена.');
    };

    const stopGoal = async (goal: RentGoalView, when: 'current' | 'next') => {
        if (!ledger) {
            return;
        }
        const body = await apply(
            () => APIUpdateRentGoal(goal.id, { retiredMonth: monthChoice(when, ledger) }),
            'Не удалось остановить цель',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setNotice('Цель остановлена. Прошлый месяц её помнит.');
    };

    const submitDeleteGoal = async () => {
        if (!dialog || dialog.kind !== 'deleteGoal') {
            return;
        }
        const body = await apply(
            () => APIDeleteRentGoal(dialog.goalId),
            'Не удалось удалить цель',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice('Цель удалена.');
    };

    const addPerson = async () => {
        if (!candidateId) {
            return;
        }
        const body = await apply(
            () => APIAddRentContributor({ userId: candidateId }),
            'Не удалось добавить человека',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setCandidateId('');
        setSheet(null);
        setNotice('Человек добавлен в список участников.');
    };

    const submitRemove = async () => {
        if (!dialog || dialog.kind !== 'remove') {
            return;
        }
        const body = await apply(
            () => APIRemoveRentContributor(dialog.userId),
            'Не удалось убрать человека',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setSheet(null);
        setNotice('Человек убран из списка. Платежи остаются в журнале.');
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
        setNotice('Платёж удалён.');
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
        setNotice('Журнал очищен. Цели на месте.');
    };

    const activePeople = (ledger?.contributors ?? []).filter((person) => person.active);
    const activeIds = new Set(activePeople.map((person) => person.userId));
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
            ...ledger.payments.map((payment) => payment.month),
            ...ledger.goals.flatMap((goal) => [
                goal.openedMonth,
                ...goal.amounts.map((point) => point.effectiveMonth),
            ]),
        ].reduce((max, month) => (month > max ? month : max), ledger.currentMonth)
        : '';
    const summary = ledger && viewedMonth
        ? allocateRentMonth(viewedMonth, ledger.goals, ledger.payments)
        : null;
    const monthPayments = (ledger?.payments ?? []).filter((payment) => payment.month === viewedMonth);
    const previousMonth = viewedMonth ? shiftRentMonth(viewedMonth, -1) : null;
    const followingMonth = viewedMonth ? shiftRentMonth(viewedMonth, 1) : null;
    const showMonthChoice = Boolean(ledger && ledger.currentMonth >= ledger.ledgerStart);
    const hasMain = Boolean(ledger?.goals.some((goal) => goal.main));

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
                            {summary.goals.length === 0 ? (
                                <p className={ui.lead}>
                                    {summary.potRubles > 0
                                        ? `Целей на этот месяц нет. Пришло ${formatRubles(summary.potRubles)}.`
                                        : 'Целей на этот месяц нет.'}
                                </p>
                            ) : (
                                <>
                                    {summary.goals.map((goal) => (
                                        <GoalCard key={goal.id} goal={goal} />
                                    ))}
                                    <p className={css.goalRemain}>{formatRentIncome(summary.incomeRubles)}</p>
                                    <p className={css.figures}>{formatRentShortfall(summary.stillNeededRubles)}</p>
                                </>
                            )}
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
                                <button
                                    type="button"
                                    className={css.tool}
                                    onClick={() => setSheet({ kind: 'participants' })}
                                >
                                    <PeopleIcon className={css.toolIcon} />
                                    Участники
                                    {activePeople.length > 0 ? (
                                        <span className={css.toolCount}>{activePeople.length}</span>
                                    ) : null}
                                </button>
                            </div>
                            <div className={css.tools}>
                                <button
                                    type="button"
                                    className={css.tool}
                                    onClick={() => setSheet({ kind: 'goals' })}
                                >
                                    <TargetIcon className={css.toolIcon} />
                                    Цели
                                </button>
                                <button
                                    type="button"
                                    className={css.tool}
                                    onClick={() => setSheet({ kind: 'roster' })}
                                >
                                    <PeopleIcon className={css.toolIcon} />
                                    Добавить участника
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
                                        Кто перевёл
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
                                        Дата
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
                                    <p className={css.due}>
                                        Пустая дата — сегодня. Платёж входит в общую сумму месяца и не привязан к цели.
                                    </p>
                                    <div className={ui.actions}>
                                        <button type="submit" className={ui.primary} disabled={busy}>
                                            Записать платёж
                                        </button>
                                    </div>
                                </form>
                            </section>
                        </ModalPopup>

                        <ModalPopup
                            isOpen={sheet?.kind === 'goals' && dialog == null}
                            onClose={() => setSheet(null)}
                            title="Цели"
                            titleId="rent-goals-title"
                        >
                            <section className={css.sheetSection} aria-label="Цели">
                                <p className={ui.lead}>
                                    Аренда повторяется каждый месяц. Разовая цель держится, пока её не закроют.
                                    Платежи общие: сначала аренда, потом остальные цели. Остаток — доход.
                                </p>
                                {ledger.goals.length === 0 ? (
                                    <p className={ui.lead}>Целей пока нет.</p>
                                ) : ledger.goals.map((goal) => (
                                    <GoalEditor
                                        key={goal.id}
                                        goal={goal}
                                        currentMonth={ledger.currentMonth}
                                        busy={busy}
                                        showWhen={showMonthChoice}
                                        onAmount={(amountRubles, when) => {
                                            void saveGoalAmount(goal, amountRubles, when);
                                        }}
                                        onInvalid={() => setError('Укажите сумму в целых рублях')}
                                        onStop={(when) => {
                                            void stopGoal(goal, when);
                                        }}
                                        onDelete={() => setDialog({
                                            kind: 'deleteGoal',
                                            goalId: goal.id,
                                            title: goal.title,
                                        })}
                                    />
                                ))}
                                <CreateGoalForm
                                    hasMain={hasMain}
                                    busy={busy}
                                    showWhen={showMonthChoice}
                                    onInvalid={() => setError('Укажите название и сумму в целых рублях')}
                                    onCreate={(input) => {
                                        void createGoal(input);
                                    }}
                                />
                            </section>
                        </ModalPopup>

                        <ModalPopup
                            isOpen={sheet?.kind === 'participants' && dialog == null}
                            onClose={() => setSheet(null)}
                            title="Участники"
                            titleId="rent-people-title"
                        >
                            <section className={css.sheetSection} aria-label="Участники">
                                <ParticipantList
                                    contributors={ledger.contributors}
                                    users={users}
                                    onOpen={(userId) => setSheet({ kind: 'person', userId })}
                                />
                            </section>
                        </ModalPopup>

                        <ModalPopup
                            isOpen={sheet?.kind === 'roster' && dialog == null}
                            onClose={() => setSheet(null)}
                            title="Добавить участника"
                            titleId="rent-roster-title"
                        >
                            <section className={css.sheetSection} aria-label="Добавить участника">
                                <p className={ui.lead}>
                                    Человек попадёт в список участников. Месячная сумма ему не назначается.
                                </p>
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
                                    <div className={ui.actions}>
                                        <button type="submit" className={ui.primary} disabled={busy || !candidateId}>
                                            Добавить
                                        </button>
                                    </div>
                                </form>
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
                                            {person.deleted ? <p className={css.handle}>Пользователь удалён</p> : null}
                                        </div>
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
                                    ) : (
                                        <p className={ui.lead}>Больше не в списке участников.</p>
                                    )}
                                </article>
                            )) : null}
                        </ModalPopup>
                    </>
                ) : null}
            </div>

            <ModalPopup
                isOpen={dialog?.kind === 'remove'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'remove' ? `Убрать ${dialog.name} из списка?` : undefined}
            >
                {dialog?.kind === 'remove' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>Прежние платежи остаются в журнале.</p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.primary} disabled={busy} onClick={() => void submitRemove()}>
                                Убрать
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
                            Платёж {dialog.name} будет удалён и в сумму месяца больше не войдёт.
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
                isOpen={dialog?.kind === 'deleteGoal'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'deleteGoal' ? `Удалить «${dialog.title}»?` : undefined}
            >
                {dialog?.kind === 'deleteGoal' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>Этот месяц её больше не покажет. Прошлые месяцы не меняются.</p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitDeleteGoal()}>
                                Удалить цель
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
                            Платежи и список участников будут удалены. Цели останутся. Вернуть удалённое нельзя.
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
