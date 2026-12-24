/**
 * @file Цели студии и общий котёл платежей.
 * На странице прогресс целей месяца.
 * Журнал, платёж, цели, участники и добавление человека открываются окном.
 * Онлайн-оплаты нет.
 */
import React, { useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import {
    ListIcon,
    PeopleIcon,
    PlusIcon,
    TargetIcon,
    TrashIcon,
} from '@/components/Icons/Icons.tsx';
import { useRentLedgerAdmin } from '@/hooks/useRentLedgerAdmin.ts';
import { RentAdminSkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import ui from '@/theme/ui.module.css';
import css from './AdminRentPage.module.css';
import { RentDialogs, type RentDialog } from './RentDialogs.tsx';
import {
    RentGoalsSheet,
    RentMarkPaymentSheet,
    RentParticipantsSheet,
    RentPaymentsSheet,
    RentPersonSheet,
    RentRosterSheet,
    type RentSheet,
} from './RentSheets.tsx';
import {
    allocateRentMonth,
    formatRentIncome,
    formatRentMonthTitle,
    formatRentShortfall,
    formatRubles,
    rentGoalKindText,
    shiftRentMonth,
    type RentGoalProgress,
    type RentPaymentLogEntry,
} from '../../../shared/rentLedger.ts';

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
 * Журнал студии для admin и super_admin.
 * @returns Страница /admin/rent
 */
export const AdminRentPage: React.FC = () => {
    const {
        ledger,
        users,
        loading,
        busy,
        error,
        notice,
        showError,
        saveGoalAmount,
        createGoal,
        stopGoal,
        deleteGoal,
        addPerson,
        removePerson,
        deletePayment,
        recordPayment,
        resetLedger,
    } = useRentLedgerAdmin();
    const [dialog, setDialog] = useState<RentDialog>(null);
    const [sheet, setSheet] = useState<RentSheet>(null);
    const [monthCursor, setMonthCursor] = useState<string | null>(null);

    const activePeople = (ledger?.contributors ?? []).filter((person) => person.active);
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
    const sheetOpen = dialog == null;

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
                {loading && !ledger ? (
                    <SkeletonSlot pending label="Загрузка аренды" skeleton={<RentAdminSkeleton />} />
                ) : null}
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

                        <RentPaymentsSheet
                            open={sheet?.kind === 'payments' && sheetOpen}
                            payments={monthPayments}
                            busy={busy}
                            onClose={() => setSheet(null)}
                            onDelete={askDeletePayment}
                        />
                        <RentMarkPaymentSheet
                            open={sheet?.kind === 'mark' && sheetOpen}
                            users={users}
                            busy={busy}
                            month={viewedMonth}
                            onClose={() => setSheet(null)}
                            onSubmit={recordPayment}
                        />
                        <RentGoalsSheet
                            open={sheet?.kind === 'goals' && sheetOpen}
                            ledger={ledger}
                            busy={busy}
                            showWhen={showMonthChoice}
                            hasMain={hasMain}
                            onClose={() => setSheet(null)}
                            onInvalidAmount={() => showError('Укажите сумму в целых рублях')}
                            onInvalidCreate={() => showError('Укажите название и сумму в целых рублях')}
                            onAmount={(goal, amountRubles, when) => {
                                void saveGoalAmount(goal, amountRubles, when);
                            }}
                            onStop={(goal, when) => {
                                void stopGoal(goal, when);
                            }}
                            onDelete={(goal) => setDialog({
                                kind: 'deleteGoal',
                                goalId: goal.id,
                                title: goal.title,
                            })}
                            onCreate={(input) => {
                                void createGoal(input).then((saved) => {
                                    if (saved) {
                                        setSheet(null);
                                    }
                                });
                            }}
                        />
                        <RentParticipantsSheet
                            open={sheet?.kind === 'participants' && sheetOpen}
                            ledger={ledger}
                            users={users}
                            onClose={() => setSheet(null)}
                            onOpen={(userId) => setSheet({ kind: 'person', userId })}
                        />
                        <RentRosterSheet
                            open={sheet?.kind === 'roster' && sheetOpen}
                            ledger={ledger}
                            users={users}
                            busy={busy}
                            onClose={() => setSheet(null)}
                            onAdd={addPerson}
                        />
                        <RentPersonSheet
                            open={sheet?.kind === 'person' && sheetOpen}
                            userId={sheet?.kind === 'person' ? sheet.userId : null}
                            ledger={ledger}
                            busy={busy}
                            onClose={() => setSheet(null)}
                            onRemove={(person) => setDialog({
                                kind: 'remove',
                                userId: person.userId,
                                name: person.name,
                            })}
                        />
                    </>
                ) : null}
            </div>

            <RentDialogs
                dialog={dialog}
                busy={busy}
                onClose={() => setDialog(null)}
                onConfirmRemove={() => {
                    if (dialog?.kind !== 'remove') {
                        return;
                    }
                    void removePerson(dialog.userId).then((saved) => {
                        if (!saved) {
                            return;
                        }
                        setDialog(null);
                        setSheet(null);
                    });
                }}
                onConfirmDeletePayment={() => {
                    if (dialog?.kind !== 'deletePayment') {
                        return;
                    }
                    void deletePayment({
                        source: dialog.source,
                        userId: dialog.userId,
                        month: dialog.month,
                        paymentId: dialog.paymentId,
                    }).then((saved) => {
                        if (saved) {
                            setDialog(null);
                        }
                    });
                }}
                onConfirmDeleteGoal={() => {
                    if (dialog?.kind !== 'deleteGoal') {
                        return;
                    }
                    void deleteGoal(dialog.goalId).then((saved) => {
                        if (saved) {
                            setDialog(null);
                        }
                    });
                }}
                onConfirmReset={() => {
                    void resetLedger().then((saved) => {
                        if (saved) {
                            setDialog(null);
                        }
                    });
                }}
            />
        </div>
    );
};
