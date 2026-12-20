import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
    PUBLIC_AUTH0_DOMAIN: {
        public: true,
        static: true
    },
    PUBLIC_AUTH0_CLIENT_ID: {
        public: true,
        static: true
    },
    PUBLIC_AUTH0_AUDIENCE: {
        public: true,
        static: true
    },
    PUBLIC_API_BASE_URL: {
        public: true,
        static: true
    }
});