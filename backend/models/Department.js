const mongoose = require('mongoose');

const DEPARTMENT_NAME_MAX_LENGTH = 80;
const DEPARTMENT_DESCRIPTION_MAX_LENGTH = 500;

const DepartmentSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: DEPARTMENT_NAME_MAX_LENGTH },
    description: { type: String, trim: true, maxlength: DEPARTMENT_DESCRIPTION_MAX_LENGTH },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now }
});

// Unique department name per organization
DepartmentSchema.index({ name: 1, organization: 1 }, { unique: true });

module.exports = mongoose.model('Department', DepartmentSchema);
