from django.urls import path

from apps.catalog import views, product_views

urlpatterns = [
    path("brands/", views.brands_view, name="catalog-brands"),
    path("brands/<int:brand_id>/", views.brand_detail_view, name="catalog-brand-detail"),
    path("categories/", views.categories_view, name="catalog-categories"),
    path("categories/<int:category_id>/", views.category_detail_view, name="catalog-category-detail"),
    path("subcategories/", views.subcategories_view, name="catalog-subcategories"),
    path("subcategory-preview/", views.subcategory_preview_view, name="catalog-subcategory-preview"),
    path("products/", product_views.products_view, name="catalog-products"),
    path("products/<int:product_id>/", product_views.product_detail_view, name="catalog-product-detail"),
    path("products/<int:product_id>/price-history/", product_views.product_price_history_view, name="catalog-product-history"),
]
