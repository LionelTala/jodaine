from django.urls import path

from apps.stock import empty_views, inventory_views, views

urlpatterns = [
    path("levels/", views.levels_view, name="stock-levels"),
    path("levels/<int:product_id>/", views.level_detail_view, name="stock-level-detail"),
    path("levels/<int:product_id>/threshold/", views.threshold_view, name="stock-threshold"),
    path("alerts/", views.alerts_view, name="stock-alerts"),
    path("summary/", views.summary_view, name="stock-summary"),
    path("receipts/", views.receipts_view, name="stock-receipts"),
    path("issues/", views.issues_view, name="stock-issues"),
    path("opening/", views.opening_view, name="stock-opening"),
    path("adjustments/", views.adjustments_view, name="stock-adjustments"),
    path("movements/", views.movements_view, name="stock-movements"),
    path("movements/<int:movement_id>/reverse/", views.reverse_view, name="stock-movement-reverse"),
    # Inventaires
    path("inventories/", inventory_views.inventories_view, name="stock-inventories"),
    path("inventories/<int:inventory_id>/", inventory_views.inventory_detail_view, name="stock-inventory-detail"),
    path("inventories/<int:inventory_id>/lines/", inventory_views.inventory_lines_view, name="stock-inventory-lines"),
    path("inventories/<int:inventory_id>/lines/<int:line_id>/count/", inventory_views.line_count_view, name="stock-inventory-line-count"),
    path("inventories/<int:inventory_id>/lines/<int:line_id>/exclude/", inventory_views.line_exclude_view, name="stock-inventory-line-exclude"),
    path("inventories/<int:inventory_id>/lines/<int:line_id>/include/", inventory_views.line_include_view, name="stock-inventory-line-include"),
    path("inventories/<int:inventory_id>/start/", inventory_views.inventory_start_view, name="stock-inventory-start"),
    path("inventories/<int:inventory_id>/submit/", inventory_views.inventory_submit_view, name="stock-inventory-submit"),
    path("inventories/<int:inventory_id>/validate/", inventory_views.inventory_validate_view, name="stock-inventory-validate"),
    path("inventories/<int:inventory_id>/reopen/", inventory_views.inventory_reopen_view, name="stock-inventory-reopen"),
    path("inventories/<int:inventory_id>/cancel/", inventory_views.inventory_cancel_view, name="stock-inventory-cancel"),
    # Emballages vides
    path("empties/levels/", empty_views.levels_view, name="stock-empties-levels"),
    path("empties/containers/", empty_views.containers_view, name="stock-empties-containers"),
    path("empties/containers/<int:container_id>/", empty_views.container_detail_view, name="stock-empties-container-detail"),
    path("empties/containers/<int:container_id>/assign/", empty_views.container_assign_view, name="stock-empties-container-assign"),
    path("empties/movements/", empty_views.movements_view, name="stock-empties-movements"),
    path("empties/movements/<int:movement_id>/reverse/", empty_views.reverse_view, name="stock-empties-movement-reverse"),
    path("empties/opening/", empty_views.opening_view, name="stock-empties-opening"),
    path("empties/returns-to-supplier/", empty_views.returns_to_supplier_view, name="stock-empties-returns"),
    path("empties/breakage/", empty_views.breakage_view, name="stock-empties-breakage"),
    path("empties/adjustments/", empty_views.adjustments_view, name="stock-empties-adjustments"),
    path("empties/counts/", empty_views.counts_view, name="stock-empties-counts"),
    path("empties/summary/", empty_views.summary_view, name="stock-empties-summary"),
    path("empties/dashboard/", empty_views.dashboard_view, name="stock-empties-dashboard"),
]