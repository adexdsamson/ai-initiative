const mongoose = require('mongoose');

/**
 * Per-organisation business calendar for SLA due dates and reminder windows.
 * Reminder/overdue jobs only act during working hours (see slaScheduler).
 */

const BusinessCalendarSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        unique: true,
        index: true
    },
    timezone: { type: String, default: 'Africa/Lagos', trim: true, maxlength: 64 },
    workingDays: {
        type: [Number],
        default: [1, 2, 3, 4, 5],
        validate: {
            validator(v) {
                return Array.isArray(v)
                    && v.length > 0
                    && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
            },
            message: 'workingDays must be integers 0–6 (Sun–Sat)'
        }
    },
    startHour: { type: Number, min: 0, max: 23, default: 8 },
    endHour: { type: Number, min: 1, max: 24, default: 17 },
    /** YYYY-MM-DD holiday dates in the calendar timezone. */
    holidays: {
        type: [String],
        default: [],
        validate: {
            validator(v) {
                return Array.isArray(v)
                    && v.every((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d));
            },
            message: 'holidays must be YYYY-MM-DD strings'
        }
    },
    /**
     * Inclusive YYYY-MM-DD range, in the calendar timezone, during which
     * requesters cannot submit cases. Empty strings mean no freeze.
     */
    freezeFrom: {
        type: String,
        default: '',
        trim: true,
        validate: {
            validator(v) {
                return v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v);
            },
            message: 'freezeFrom must be YYYY-MM-DD or empty'
        }
    },
    freezeTo: {
        type: String,
        default: '',
        trim: true,
        validate: {
            validator(v) {
                return v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v);
            },
            message: 'freezeTo must be YYYY-MM-DD or empty'
        }
    },
    /** Wall-clock hours before dueAt when slaStatus becomes "due" and a reminder may fire. */
    reminderLeadHours: { type: Number, min: 0.5, max: 48, default: 2 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

BusinessCalendarSchema.pre('save', function updateTimestamp(next) {
    this.updatedAt = new Date();
    next();
});

module.exports = mongoose.model('BusinessCalendar', BusinessCalendarSchema);
