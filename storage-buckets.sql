--
-- PostgreSQL database dump
--

\restrict aSNj3uzEi6wxqlgGNyvCR9F71VTehZ8WzzROl3VWrTXOtyXYrBqBKGTzciw6qbQ

-- Dumped from database version 17.12
-- Dumped by pg_dump version 17.12 (Ubuntu 17.12-1.pgdg26.04+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: buckets; Type: TABLE DATA; Schema: storage; Owner: -
--

INSERT INTO storage.buckets VALUES ('lwb-delivery-pod', 'lwb-delivery-pod', NULL, '2026-10-20 17:42:01.566156+00', '2026-10-20 17:42:01.566156+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-market-photos', 'lwb-market-photos', NULL, '2026-10-26 07:21:50.63929+00', '2026-10-26 07:21:50.63929+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-return-photos', 'lwb-return-photos', NULL, '2026-10-27 05:09:18.951775+00', '2026-10-27 05:09:18.951775+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-godown-photos', 'lwb-godown-photos', NULL, '2026-10-29 05:13:17.176658+00', '2026-10-29 05:13:17.176658+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-complaint-photos', 'lwb-complaint-photos', NULL, '2026-10-29 05:26:14.298104+00', '2026-10-29 05:26:14.298104+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-acc-bills', 'lwb-acc-bills', NULL, '2026-10-30 11:04:30.988756+00', '2026-10-30 11:04:30.988756+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-banners', 'lwb-banners', NULL, '2026-10-31 05:16:28.618824+00', '2026-10-31 05:16:28.618824+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-sales-bills', 'lwb-sales-bills', NULL, '2026-11-02 15:03:10.948236+00', '2026-11-02 15:03:10.948236+00', false, false, 31457280, '{application/pdf,image/jpeg,image/png}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-rate-circulars', 'lwb-rate-circulars', NULL, '2026-11-06 18:19:56.343446+00', '2026-11-06 18:19:56.343446+00', false, false, 10485760, '{image/jpeg,image/png,image/webp,application/pdf}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-sku-photos', 'lwb-sku-photos', NULL, '2026-11-13 08:43:23.317005+00', '2026-11-13 08:43:23.317005+00', true, false, 1048576, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-documents', 'lwb-documents', NULL, '2026-10-31 17:18:45.086465+00', '2026-10-31 17:18:45.086465+00', false, false, 52428800, '{image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime,video/webm,video/3gpp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-task-photos', 'lwb-task-photos', NULL, '2026-12-11 07:01:59.832239+00', '2026-12-11 07:01:59.832239+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-gate-pallet-photos', 'lwb-gate-pallet-photos', NULL, '2026-12-16 09:53:36.476141+00', '2026-12-16 09:53:36.476141+00', false, false, 5242880, '{image/jpeg,image/png,image/webp}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);
INSERT INTO storage.buckets VALUES ('lwb-pay-shots', 'lwb-pay-shots', NULL, '2026-12-22 05:09:30.247388+00', '2026-12-22 05:09:30.247388+00', false, false, 5242880, '{image/jpeg}', NULL, 'STANDARD', 'DISABLED', NULL, NULL);


--
-- PostgreSQL database dump complete
--

\unrestrict aSNj3uzEi6wxqlgGNyvCR9F71VTehZ8WzzROl3VWrTXOtyXYrBqBKGTzciw6qbQ

