/**
 * @file История общей месячной ставки. Значения по умолчанию нет:
 * сумму вводит администратор. Прошлый месяц эту историю не переписывает.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';

/** Ставка, действующая с указанного месяца включительно. */
export interface RentRateDoc {
    effectiveMonth: string;
    amountRubles: number;
    setBy: string;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Hydrated-документ ставки. */
export type RentRateDocument = HydratedDocument<RentRateDoc>;

const rentRateSchema = new mongoose.Schema(
    {
        effectiveMonth: {
            type: String,
            required: true,
            unique: true,
            match: /^\d{4}-(0[1-9]|1[0-2])$/,
        },
        amountRubles: {
            type: Number,
            required: true,
            min: 1,
        },
        setBy: {
            type: String,
            required: true,
        },
    },
    { timestamps: true },
);

const RentRate =
    (mongoose.models.RentRate as Model<RentRateDoc> | undefined)
    ?? mongoose.model<RentRateDoc>('RentRate', rentRateSchema);

export default RentRate;
