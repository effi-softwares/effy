-- 123: what drivers are told. Ten new notification types; no table or column.

-- +goose Up
ALTER TABLE public.notification DROP CONSTRAINT notification_type_check;
ALTER TABLE public.notification ADD CONSTRAINT notification_type_check CHECK (type = ANY (ARRAY[
    'order_paid', 'order_ready', 'order_out_for_delivery', 'order_delivered', 'shop_new_order', 'run_assigned',
    'shop_awaiting_pick', 'shop_out_of_stock', 'shop_low_stock', 'shop_refund_proposed', 'shop_product_approved',
    'shop_product_sent_back', 'points_credited', 'points_expiring', 'order_with_courier', 'order_delivery_changed',
    'run_changed', 'run_withdrawn', 'run_opens_soon',
    'shop_product_held', 'shop_product_released', 'shop_product_added_by_effy', 'shop_products_imported',
    'driver_runs_today',
    'customer_message', 'driver_message', 'shop_message',
    'run_open', 'run_overdue', 'run_go_ahead', 'delivery_report_closed', 'package_hold_settled', 'vehicle_cleared',
    'vehicle_changed', 'duty_ended', 'returns_due', 'driver_test']));

-- +goose Down
DELETE FROM public.notification WHERE type = ANY (ARRAY[
    'run_open', 'run_overdue', 'run_go_ahead', 'delivery_report_closed', 'package_hold_settled', 'vehicle_cleared',
    'vehicle_changed', 'duty_ended', 'returns_due', 'driver_test']);
ALTER TABLE public.notification DROP CONSTRAINT notification_type_check;
ALTER TABLE public.notification ADD CONSTRAINT notification_type_check CHECK (type = ANY (ARRAY[
    'order_paid', 'order_ready', 'order_out_for_delivery', 'order_delivered', 'shop_new_order', 'run_assigned',
    'shop_awaiting_pick', 'shop_out_of_stock', 'shop_low_stock', 'shop_refund_proposed', 'shop_product_approved',
    'shop_product_sent_back', 'points_credited', 'points_expiring', 'order_with_courier', 'order_delivery_changed',
    'run_changed', 'run_withdrawn', 'run_opens_soon',
    'shop_product_held', 'shop_product_released', 'shop_product_added_by_effy', 'shop_products_imported',
    'driver_runs_today',
    'customer_message', 'driver_message', 'shop_message']));
