/**
 * @file Отдельный приход за месяц аренды студии.
 * Это деньги, которые не легли в открытое начисление участника:
 * человек не из списка, без аккаунта, или за месяц без открытого долга.
 * Начисление ради того, чтобы «положить» деньги, не создаётся.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';

/** Один приход, не привязанный к начислению. */
export interface RentIncomeDoc {
    month: string;
    amountRubles: number;
    paidOn: Date;
    payerName: string;
    /** Id пользователя, если его выбрали из списка. Пусто — имя введено вручную. */
    userId: string;
    note: string;
    recordedBy: string;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Hydrated-документ прихода. */
export type RentIncomeDocument = HydratedDocument<RentIncomeDoc>;

const rentIncomeSchema = new mongoose.Schema(
    {
        month: {
            type: String,
            required: true,
            match: /^\d{4}-(0[1-9]|1[0-2])$/,
        },
        amountRubles: {
            type: Number,
            required: true,
            min: 1,
        },
        paidOn: {
            type: Date,
            required: true,
        },
        payerName: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },
        userId: {
            type: String,
            default: '',
        },
        note: {
            type: String,
            default: '',
            maxlength: 500,
        },
        recordedBy: {
            type: String,
            required: true,
        },
    },
    { timestamps: true },
);

rentIncomeSchema.index({ month: 1 });

const RentIncome =
    (mongoose.models.RentIncome as Model<RentIncomeDoc> | undefined)
    ?? mongoose.model<RentIncomeDoc>('RentIncome', rentIncomeSchema);

export default RentIncome;
