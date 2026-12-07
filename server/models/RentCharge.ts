/**
 * @file Начисление аренды: один документ на участника и месяц.
 * `amountDue` — ставка, которая действовала, когда месяц открыли
 * или когда её ещё можно было поменять (нет платежей и нет списания).
 * У платежа есть свой id: по нему админ удаляет одну принятую сумму.
 * Заметка к платежу видна в админском журнале и в личный ответ не входит.
 */
import mongoose, { type HydratedDocument, type Model, type Types } from 'mongoose';

/** Принятая сумма. `_id` появляется при записи и нужен для удаления. */
export interface RentPaymentDoc {
    _id?: Types.ObjectId;
    amountRubles: number;
    recordedAt: Date;
    recordedBy: string;
    /** Заметка к платежу. В личный журнал не отдаётся. */
    note?: string;
}

/** Месяц одного участника. */
export interface RentChargeDoc {
    userId: string;
    month: string;
    amountDue: number;
    payments: RentPaymentDoc[];
    waived: boolean;
    waivedAt?: Date | null;
    waivedBy?: string;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Hydrated-документ начисления. */
export type RentChargeDocument = HydratedDocument<RentChargeDoc>;

const rentPaymentSchema = new mongoose.Schema(
    {
        amountRubles: {
            type: Number,
            required: true,
            min: 1,
        },
        recordedAt: {
            type: Date,
            required: true,
        },
        recordedBy: {
            type: String,
            required: true,
        },
        note: {
            type: String,
            default: '',
            maxlength: 500,
        },
    },
    { _id: true },
);

const rentChargeSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true,
        },
        month: {
            type: String,
            required: true,
            match: /^\d{4}-(0[1-9]|1[0-2])$/,
        },
        amountDue: {
            type: Number,
            required: true,
            min: 1,
        },
        payments: {
            type: [rentPaymentSchema],
            default: [],
        },
        waived: {
            type: Boolean,
            default: false,
        },
        waivedAt: {
            type: Date,
            default: null,
        },
        waivedBy: {
            type: String,
            default: '',
        },
    },
    { timestamps: true },
);

rentChargeSchema.index({ userId: 1, month: 1 }, { unique: true });

const RentCharge =
    (mongoose.models.RentCharge as Model<RentChargeDoc> | undefined)
    ?? mongoose.model<RentChargeDoc>('RentCharge', rentChargeSchema);

export default RentCharge;
