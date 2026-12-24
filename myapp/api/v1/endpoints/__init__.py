from fastapi import APIRouter
from .catalog_routes import router as catalog_router

from myapp.loco.api.case_routes import router as case_router
from .references_routes import router as references_router
from .auth_routes import router as auth_router
from .user_routes import router as user_router
from .personal_account_routes import router as personal_account_router
from .admin_user_routes import router as admin_user_router
from .files_routes import router as files_router
from .warranty_routes import router as warranty_router
from myapp.loco.api.equipment_routes import router as equipment_router
from myapp.train.api.case_routes import router as train_router
from .omega.product_passport_routes import router as product_passport_router
from .omega.omega_stock_routes import router as omega_stock_router
from .restricted_view_routes import router as restricted_view_router
from .case_events_routes import router as case_events_router

endpoints_router = APIRouter()
endpoints_router.include_router(case_events_router)
endpoints_router.include_router(restricted_view_router)  # /restricted/cases/**
endpoints_router.include_router(auth_router)  # /auth/**
endpoints_router.include_router(user_router)  # /users/**
endpoints_router.include_router(personal_account_router)
endpoints_router.include_router(admin_user_router)
endpoints_router.include_router(
    case_router
)  # /cases/** (включает warranty_router и export_router)
endpoints_router.include_router(files_router)  # /files/**
endpoints_router.include_router(references_router)  # /references/**
endpoints_router.include_router(equipment_router)  # /equipment/**
endpoints_router.include_router(product_passport_router)  # /product-passports/**
endpoints_router.include_router(omega_stock_router)  # /omega-stock/**
endpoints_router.include_router(train_router)  # /train/**
endpoints_router.include_router(catalog_router)  # /catalog/**
