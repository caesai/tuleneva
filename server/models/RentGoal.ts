/**
 * @file Цели студии. Аренда — основная и постоянная.
 * Разовая цель хранит одну сумму и живёт, пока общий котёл её не закроет.
 * Прошлый месяц эту историю не переписывает: сумма постоянной цели
 * меняется новой точкой, а не заменой старой.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';

/** Точка суммы постоянной цели. */
export interface RentGoalAmountDoc {
    effectiveMonth: string;
    amountRubles: number;
}

/** Одна цель журнала. */
export interface RentGoalDoc {
    title: string;
    kind: 'permanent' | 'oneoff';
    main: boolean;
    openedMonth: string;
    retiredMonth?: string | null;
    amounts: RentGoalAmountDoc[];
    sortOrder: number;
    createdBy: string;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Hydrated-документ цели. */
export type RentGoalDocument = HydratedDocument<RentGoalDoc>;

const rentGoalAmountSchema = new mongoose.Schema(
    {
        effectiveMonth: {
            type: String,
            required: true,
            match: /^\d{4}-(0[1-9]|1[0-2])$/,
        },
        amountRubles: {
            type: Number,
            required: true,
            min: 1,
        },
    },
    { _id: false },
);

const rentGoalSchema = new mongoose.Schema(
    {
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 80,
        },
        kind: {
            type: String,
            required: true,
            enum: ['permanent', 'oneoff'],
        },
        main: {
            type: Boolean,
            default: false,
        },
        openedMonth: {
            type: String,
            required: true,
            match: /^\d{4}-(0[1-9]|1[0-2])$/,
        },
        retiredMonth: {
            type: String,
            default: null,
        },
        amounts: {
            type: [rentGoalAmountSchema],
            required: true,
        },
        sortOrder: {
            type: Number,
            required: true,
            default: 0,
        },
        createdBy: {
            type: String,
            required: true,
        },
    },
    { timestamps: true },
);

/** Основная цель одна. Остальные цели под этот индекс не попадают. */
rentGoalSchema.index(
    { main: 1 },
    { unique: true, partialFilterExpression: { main: true } },
);

const RentGoal =
    (mongoose.models.RentGoal as Model<RentGoalDoc> | undefined)
    ?? mongoose.model<RentGoalDoc>('RentGoal', rentGoalSchema);

export default RentGoal;
