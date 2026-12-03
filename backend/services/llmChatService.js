'use strict';

const { logger } = require('../lib/logger');
const { isAiEnabled } = require('./llmChatHelpers');
const { getOpenAIService, isOpenAIConfigured } = require('./OpenAIService');

const CHAT_METHODS = [
    'createCompletion',
    'analyzeProject',
    'analyzePriorityOnly',
    'evaluateSingleRule',
    'summarizeFinalDecision',
    'analyzeRulesOnly'
];

const PROVIDER = 'azure';

let lastUsedProvider = null;
let lastUsedModel = null;

function createAiDisabledError() {
    const error = new Error('AI functionality is disabled. Set ENABLE_AI=true to enable.');
    error.code = 'AI_DISABLED';
    error.status = 503;
    return error;
}

async function callChatMethod(methodName, args) {
    if (!isAiEnabled()) {
        throw createAiDisabledError();
    }
    if (!isOpenAIConfigured()) {
        throw new Error('No chat LLM is configured. Set the AZURE_OPENAI_* settings.');
    }

    try {
        const service = getOpenAIService();
        const result = await service[methodName](...args);
        lastUsedProvider = PROVIDER;
        lastUsedModel = service?.config?.deployment || null;
        return result;
    } catch (error) {
        logger.warn({ err: error, provider: PROVIDER, method: methodName }, 'Chat LLM provider failed');
        throw error;
    }
}

const llmChatService = {
    isAiEnabled,
    getLastUsedProvider: () => lastUsedProvider,
    getLastUsedModel: () => lastUsedModel
};

for (const methodName of CHAT_METHODS) {
    llmChatService[methodName] = (...args) => callChatMethod(methodName, args);
}

const summarizeChat = llmChatService.summarizeFinalDecision;
llmChatService.summarizeFinalDecision = async (...args) => {
    try {
        return await summarizeChat(...args);
    } catch (error) {
        if (error?.code === 'AI_DISABLED') throw error;
        logger.error({ err: error }, 'Chat LLM final summary error');
        return '';
    }
};

module.exports = llmChatService;
