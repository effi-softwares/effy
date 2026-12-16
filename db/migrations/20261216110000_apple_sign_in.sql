-- 132 (constitution v4.7.0): Sign in with Apple. Apple's refresh token for a customer who signed in through the iPhone's
-- native sheet, encrypted (AES-256-GCM, key in Secrets Manager), kept only so that erasing the account can revoke Effy's
-- authorization - Apple's rule for apps that offer Sign in with Apple. Keyed by the sign-in id: a first sign-in comes
-- before the customer's own record exists. Written by the customer service's Apple route; read and deleted by erasure.

-- +goose Up

CREATE TABLE public.customer_apple_authorization (
    customer_sub text PRIMARY KEY,
    apple_sub text NOT NULL,
    refresh_token_ciphertext bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE public.customer_apple_authorization FROM effy_shopper;

-- +goose Down

DROP TABLE public.customer_apple_authorization;
