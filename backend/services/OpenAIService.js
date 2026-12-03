const OpenAI = require('openai');
const { logger } = require('../lib/logger');
const {
    readEnvAny,
    toNumberOr,
    parseJsonPayload,
    createChatAnalysisApi
} = require('./llmChatHelpers');

function resolveOpenAIConfig() {
    const profile = readEnvAny(['AZURE_OPENAI_PROFILE', 'OPENAI_PROFILE'], 'default').toLowerCase();
    const preferKimi = profile.includes('kimi');

    const apiKeyKeys = preferKimi
        ? ['Azure_openai_kimi2.5_key', 'AZURE_OPENAI_API_KEY']
        : ['AZURE_OPENAI_API_KEY', 'Azure_openai_kimi2.5_key'];
    const endpointKeys = preferKimi
        ? ['Azure_openai_kimi2.5_endpoint', 'AZURE_OPENAI_ENDPOINT']
        : ['AZURE_OPENAI_ENDPOINT', 'Azure_openai_kimi2.5_endpoint'];
    const deploymentKeys = preferKimi
        ? ['Azure_openai_kimi2.5_deployment_name', 'AZURE_OPENAI_DEPLOYMENT_NAME']
        : ['AZURE_OPENAI_DEPLOYMENT_NAME', 'Azure_openai_kimi2.5_deployment_name'];
    const versionKeys = preferKimi
        ? ['Azure_openai_kimi2.5_version', 'AZURE_OPENAI_API_VERSION']
        : ['AZURE_OPENAI_API_VERSION', 'Azure_openai_kimi2.5_version'];
    const targetUriKeys = preferKimi
        ? ['Azure_openai_kimi2.5_target_uri', 'AZURE_OPENAI_TARGET_URI']
        : ['AZURE_OPENAI_TARGET_URI', 'Azure_openai_kimi2.5_target_uri'];

    const apiKey = readEnvAny(apiKeyKeys);
    let endpoint = readEnvAny(endpointKeys);
    let deployment = readEnvAny(deploymentKeys);
    let apiVersion = readEnvAny(versionKeys);
    const targetUri = readEnvAny(targetUriKeys);

    if (targetUri) {
        try {
            const parsed = new URL(targetUri);
            if (!endpoint) endpoint = parsed.origin;
            if (!apiVersion) apiVersion = parsed.searchParams.get('api-version') || apiVersion;

            const deploymentMatch = parsed.pathname.match(/\/openai\/deployments\/([^/]+)/i);
            if (!deployment && deploymentMatch?.[1]) {
                deployment = decodeURIComponent(deploymentMatch[1]);
            }
        } catch (_) {
            // Ignore invalid target URI and continue with explicit env vars.
        }
    }

    const cleanEndpoint = endpoint.replace(/\/+$/, '');
    const baseURL = cleanEndpoint && deployment
        ? `${cleanEndpoint}/openai/deployments/${deployment}`
        : '';

    const temperatures = {
        rules: toNumberOr(readEnvAny(['AI_TEMPERATURE_RULE_EVAL']), 0),
        priority: toNumberOr(readEnvAny(['AI_TEMPERATURE_PRIORITY']), 0),
        summary: toNumberOr(readEnvAny(['AI_TEMPERATURE_SUMMARY']), 0)
    };

    return {
        profile,
        apiKey,
        endpoint: cleanEndpoint,
        deployment,
        apiVersion,
        baseURL,
        temperatures
    };
}

function isOpenAIConfigured() {
    const config = resolveOpenAIConfig();
    return Boolean(config.apiKey && config.baseURL && config.apiVersion && config.deployment);
}

class OpenAIService {
    constructor() {
        this.config = resolveOpenAIConfig();
        if (!this.config.apiKey || !this.config.baseURL || !this.config.apiVersion || !this.config.deployment) {
            throw new Error(
                'Azure OpenAI config missing. Set AZURE_OPENAI_* vars or Azure_openai_kimi2.5_* vars.'
            );
        }
        this.client = new OpenAI({
            apiKey: this.config.apiKey,
            baseURL: this.config.baseURL,
            defaultQuery: { 'api-version': this.config.apiVersion },
            defaultHeaders: { 'api-key': this.config.apiKey }
        });

        const analysis = createChatAnalysisApi({
            complete: this.createCompletion.bind(this),
            temperatures: this.config.temperatures
        });
        Object.assign(this, analysis);
    }

    async createCompletion(messages, options = {}) {
        const {
            temperature = 0,
            parseJson = true,
            maxTokens
        } = options;
        const requestPayload = {
            messages,
            model: this.config.deployment,
            temperature
        };

        if (Number.isFinite(maxTokens) && maxTokens > 0) {
            requestPayload.max_tokens = maxTokens;
        }

        if (parseJson) {
            requestPayload.response_format = { type: 'json_object' };
        }

        let completion;
        try {
            completion = await this.client.chat.completions.create(requestPayload);
        } catch (error) {
            const message = String(error?.message || '').toLowerCase();
            const unsupportedJsonMode =
                parseJson &&
                (message.includes('response_format') ||
                    message.includes('json_object') ||
                    message.includes('unsupported'));

            if (!unsupportedJsonMode) throw error;

            const fallbackPayload = {
                messages,
                model: this.config.deployment,
                temperature
            };
            if (Number.isFinite(maxTokens) && maxTokens > 0) {
                fallbackPayload.max_tokens = maxTokens;
            }
            completion = await this.client.chat.completions.create(fallbackPayload);
        }

        const content = completion?.choices?.[0]?.message?.content || '';
        return parseJson ? parseJsonPayload(content) : content;
    }
}

let instance = null;

function getOpenAIService() {
    if (!instance) {
        instance = new OpenAIService();
        logger.info({
            provider: 'azure',
            deployment: instance.config.deployment,
            profile: instance.config.profile
        }, 'Azure OpenAI chat client initialized');
    }
    return instance;
}

function resetOpenAIServiceForTests() {
    instance = null;
}

module.exports = {
    OpenAIService,
    getOpenAIService,
    isOpenAIConfigured,
    resolveOpenAIConfig,
    __internal: {
        resetOpenAIServiceForTests
    }
};
