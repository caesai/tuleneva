/**
 * @file Закрытый день студии. Это не бронь: отмена последней репетиции
 * документ не удаляет, а пустой день без записи здесь остаётся открытым.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';

/**
 * День, когда новые брони не принимаются.
 * `date` — полночь UTC календарного числа Europe/Moscow, как у Rehearsal.
 */
export interface ClosedDayDoc {
    date: Date;
    /** Короткий комментарий. Пустая строка — без причины. */
    note: string;
    /** Id администратора, который закрыл день. */
    closedBy: string;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Hydrated-документ ClosedDay. */
export type ClosedDayDocument = HydratedDocument<ClosedDayDoc>;

const closedDaySchema = new mongoose.Schema(
    {
        date: {
            type: Date,
            required: true,
            unique: true,
        },
        note: {
            type: String,
            default: '',
            maxlength: 200,
        },
        closedBy: {
            type: String,
            required: true,
        },
    },
    {
        timestamps: true,
    },
);

const ClosedDay =
    (mongoose.models.ClosedDay as Model<ClosedDayDoc> | undefined)
    ?? mongoose.model<ClosedDayDoc>('ClosedDay', closedDaySchema);

export default ClosedDay;
