/**
 * @file Окна журнала аренды: платежи, отметка, цели, участники и карточка человека.
 * Поля форм живут в окне. Отметка платежа и выбор человека остаются смонтированными,
 * чтобы закрытие без сохранения не стирало ввод.
 */
import React, { useState } from 'react';
import { ChevronRightIcon } from '@/components/Icons/Icons.tsx';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { UserCard } from '@/components/UserCard/UserCard.tsx';
import { parseRubles, type RentPaymentDraft } from '@/hooks/useRentLedgerAdmin.ts';
import type { IUser } from '@/types/user.types.ts';
import ui from '@/theme/ui.module.css';
import css from './AdminRentPage.module.css';
import { formatPaidOn, participantCard } from './rentAdminHelpers.ts';
import {
    formatRentMonthFrom,
    formatRentMonthTitle,
    formatRubles,
    rentDisplayName,
    rentGoalKindText,
    type RentAdminResponse,
    type RentGoalKind,
    type RentGoalView,
    type RentPaymentLogEntry,
} from '../../../shared/rentLedger.ts';

/** Окно с журналом, формой или карточкой человека. */
export type RentSheet =
    | { kind: 'payments' }
    | { kind: 'mark' }
    | { kind: 'goals' }
    | { kind: 'participants' }
    | { kind: 'roster' }
    | { kind: 'person'; userId: string }
    | null;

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
 * @param props.hasMain Есть ли уже аренда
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
 * @param props.currentMonth Текущий месяц журнала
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
 * Журнал платежей просматриваемого месяца.
 * @param props.open Окно открыто
 * @param props.payments Платежи месяца
 * @param props.busy Идёт сохранение
 * @param props.onClose Закрыть окно
 * @param props.onDelete Спросить подтверждение удаления
 * @returns Окно платежей
 */
export const RentPaymentsSheet: React.FC<{
    open: boolean;
    payments: RentPaymentLogEntry[];
    busy: boolean;
    onClose: () => void;
    onDelete: (payment: RentPaymentLogEntry) => void;
}> = ({ open, payments, busy, onClose, onDelete }) => (
    <ModalPopup
        isOpen={open}
        onClose={onClose}
        title="Платежи"
        titleId="rent-payments-title"
    >
        <section className={css.sheetSection} aria-label="Платежи">
            {payments.length === 0 ? (
                <p className={ui.lead}>За этот месяц платежей нет.</p>
            ) : (
                <ul className={css.ledger}>
                    {payments.map((payment) => (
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
                                    onClick={() => onDelete(payment)}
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
);

/**
 * Форма записи платежа в котёл месяца.
 * Поля хранятся здесь и не сбрасываются при закрытии без сохранения.
 * @param props.open Окно открыто
 * @param props.users Люди студии
 * @param props.busy Идёт сохранение
 * @param props.month Просматриваемый месяц
 * @param props.onClose Закрыть окно
 * @param props.onSubmit Записать платёж
 * @returns Окно формы
 */
export const RentMarkPaymentSheet: React.FC<{
    open: boolean;
    users: IUser[];
    busy: boolean;
    month: string;
    onClose: () => void;
    onSubmit: (draft: RentPaymentDraft) => Promise<boolean>;
}> = ({ open, users, busy, month, onClose, onSubmit }) => {
    const [payerChoice, setPayerChoice] = useState('');
    const [payerName, setPayerName] = useState('');
    const [paymentAmount, setPaymentAmount] = useState('');
    const [paymentDate, setPaymentDate] = useState('');
    const [paymentNote, setPaymentNote] = useState('');
    const payers = users
        .filter((person) => person._id)
        .slice()
        .sort((left, right) => rentDisplayName(left).localeCompare(rentDisplayName(right), 'ru'));

    return (
        <ModalPopup
            isOpen={open}
            onClose={onClose}
            title="Отметить платёж"
            titleId="rent-mark-title"
        >
            <section className={css.sheetSection} aria-label="Отметить платёж">
                <form
                    className={ui.stack}
                    onSubmit={(event) => {
                        event.preventDefault();
                        void onSubmit({
                            month,
                            payerChoice,
                            payerName,
                            paymentAmount,
                            paymentDate,
                            paymentNote,
                        }).then((saved) => {
                            if (!saved) {
                                return;
                            }
                            setPayerChoice('');
                            setPayerName('');
                            setPaymentAmount('');
                            setPaymentDate('');
                            setPaymentNote('');
                            onClose();
                        });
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
    );
};

/**
 * Правка целей месяца и форма новой цели.
 * @param props.open Окно открыто
 * @param props.ledger Журнал
 * @param props.busy Идёт сохранение
 * @param props.showWhen Есть выбор месяца
 * @param props.hasMain Есть ли уже аренда
 * @param props.onClose Закрыть окно
 * @param props.onInvalid Ошибка проверки формы
 * @param props.onAmount Сохранить сумму
 * @param props.onStop Остановить цель
 * @param props.onDelete Спросить удаление цели
 * @param props.onCreate Добавить цель
 * @returns Окно целей
 */
export const RentGoalsSheet: React.FC<{
    open: boolean;
    ledger: RentAdminResponse;
    busy: boolean;
    showWhen: boolean;
    hasMain: boolean;
    onClose: () => void;
    onInvalidAmount: () => void;
    onInvalidCreate: () => void;
    onAmount: (goal: RentGoalView, amountRubles: number, when: 'current' | 'next') => void;
    onStop: (goal: RentGoalView, when: 'current' | 'next') => void;
    onDelete: (goal: RentGoalView) => void;
    onCreate: (input: {
        title: string;
        amountRubles: number;
        kind: RentGoalKind;
        when: 'current' | 'next';
        main: boolean;
    }) => void;
}> = ({
    open,
    ledger,
    busy,
    showWhen,
    hasMain,
    onClose,
    onInvalidAmount,
    onInvalidCreate,
    onAmount,
    onStop,
    onDelete,
    onCreate,
}) => (
    <ModalPopup
        isOpen={open}
        onClose={onClose}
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
                    showWhen={showWhen}
                    onAmount={(amountRubles, when) => {
                        onAmount(goal, amountRubles, when);
                    }}
                    onInvalid={onInvalidAmount}
                    onStop={(when) => {
                        onStop(goal, when);
                    }}
                    onDelete={() => onDelete(goal)}
                />
            ))}
            <CreateGoalForm
                hasMain={hasMain}
                busy={busy}
                showWhen={showWhen}
                onInvalid={onInvalidCreate}
                onCreate={onCreate}
            />
        </section>
    </ModalPopup>
);

/**
 * Список активных участников.
 * @param props.open Окно открыто
 * @param props.ledger Журнал
 * @param props.users Люди студии
 * @param props.onClose Закрыть окно
 * @param props.onOpen Открыть карточку человека
 * @returns Окно участников
 */
export const RentParticipantsSheet: React.FC<{
    open: boolean;
    ledger: RentAdminResponse;
    users: IUser[];
    onClose: () => void;
    onOpen: (userId: string) => void;
}> = ({ open, ledger, users, onClose, onOpen }) => (
    <ModalPopup
        isOpen={open}
        onClose={onClose}
        title="Участники"
        titleId="rent-people-title"
    >
        <section className={css.sheetSection} aria-label="Участники">
            <ParticipantList
                contributors={ledger.contributors}
                users={users}
                onOpen={onOpen}
            />
        </section>
    </ModalPopup>
);

/**
 * Выбор человека, которого ещё нет в списке участников.
 * Выбранный человек хранится здесь и не сбрасывается при закрытии без сохранения.
 * @param props.open Окно открыто
 * @param props.ledger Журнал
 * @param props.users Люди студии
 * @param props.busy Идёт сохранение
 * @param props.onClose Закрыть окно
 * @param props.onAdd Добавить выбранного человека
 * @returns Окно добавления
 */
export const RentRosterSheet: React.FC<{
    open: boolean;
    ledger: RentAdminResponse;
    users: IUser[];
    busy: boolean;
    onClose: () => void;
    onAdd: (userId: string) => Promise<boolean>;
}> = ({ open, ledger, users, busy, onClose, onAdd }) => {
    const [candidateId, setCandidateId] = useState('');
    const activeIds = new Set(
        ledger.contributors.filter((person) => person.active).map((person) => person.userId),
    );
    const candidates = users.filter((person) => person._id && !activeIds.has(person._id));

    return (
        <ModalPopup
            isOpen={open}
            onClose={onClose}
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
                        void onAdd(candidateId).then((saved) => {
                            if (!saved) {
                                return;
                            }
                            setCandidateId('');
                            onClose();
                        });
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
    );
};

/**
 * Карточка одного участника и кнопка «Убрать из списка».
 * @param props.open Окно открыто
 * @param props.userId Кого показать
 * @param props.ledger Журнал
 * @param props.busy Идёт сохранение
 * @param props.onClose Закрыть окно
 * @param props.onRemove Спросить подтверждение
 * @returns Окно человека
 */
export const RentPersonSheet: React.FC<{
    open: boolean;
    userId: string | null;
    ledger: RentAdminResponse;
    busy: boolean;
    onClose: () => void;
    onRemove: (person: { userId: string; name: string }) => void;
}> = ({ open, userId, ledger, busy, onClose, onRemove }) => {
    const person = userId
        ? ledger.contributors.find((candidate) => candidate.userId === userId)
        : undefined;
    return (
        <ModalPopup
            isOpen={open}
            onClose={onClose}
            title={person?.displayName}
            titleId="rent-person-title"
        >
            {userId ? ledger.contributors.filter((candidate) => candidate.userId === userId).map((candidate) => (
                <article key={candidate.userId} className={`${css.person} ${css.personInSheet}`} aria-label={candidate.displayName}>
                    <div className={css.personHead}>
                        <div>
                            {candidate.username ? <p className={css.handle}>@{candidate.username}</p> : null}
                            {candidate.deleted ? <p className={css.handle}>Пользователь удалён</p> : null}
                        </div>
                    </div>
                    {candidate.active ? (
                        <div className={ui.actions}>
                            <button
                                type="button"
                                className={ui.secondary}
                                disabled={busy}
                                onClick={() => onRemove({
                                    userId: candidate.userId,
                                    name: candidate.displayName,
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
    );
};
