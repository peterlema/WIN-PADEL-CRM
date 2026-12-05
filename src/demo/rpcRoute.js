// Same parameter mapping as win-api; only the execution destination is in-memory.
export function rpcFor(action,data,token){
 if(action.startsWith('events.'))return {name:'win_events_api',params:{p_token:token,p_action:action.slice(7),p:data}}
 if(action==='courts.schedule.list')return {name:'win_courts_schedule_list',params:{p_token:token}}
 if(action==='courts.receivers')return {name:'win_courts_receivers',params:{p_token:token}}
 if(action==='courts.schedule.set')return {name:'win_courts_schedule_set',params:{p_token:token,p_account_id:data.accountId,p_weekday:data.weekday,p_from:data.from,p_to:data.to}}
 if(action==='courts.schedule.delete')return {name:'win_courts_schedule_delete',params:{p_token:token,p_id:data.id}}
 if(action.startsWith('calendar.abonoDesk.'))return {name:'win_abono_desk_api',params:{p_token:token,p_action:action.slice(19),p:data}}
 const groups=[['shop.','win_shop_api',5],['bar.inventory.','win_bar_inventory_api',14],['bar.employee.','win_bar_employee_api',13],['users.','win_users_api',6],['calendar.','win_calendar_api',9],['ops.','win_ops_api',4]]
 if(action==='calendar.move')return {name:'win_calendar_move',params:{p_token:token,p:data}}
 for(const [prefix,name,length] of groups)if(action.startsWith(prefix))return {name,params:{p_token:token,p_action:action.slice(length),[prefix==='ops.'?'p_data':'p']:data}}
    let name="", params={p_token:token};
    if(action==="admin.finance"){name="win_admin_finance_report";params.p_start=data.start;params.p_end=data.end;}
    else if(action==="admin.control"){name="win_admin_cash_control";params.p_start=data.start;params.p_end=data.end;}
    else if(action==="reception.overview") name="win_reception_overview";
    else if(action==="config.list") name="win_config_list";
    else if(action==="settings.get") name="win_settings_get";
    else if(action==="config.setting.set"){name="win_config_setting_set";Object.assign(params,{p_key:data.key,p_value:data.value});}
    else if(action==="config.item.save"){
      name="win_config_item_save";
      Object.assign(params,{p_id:data.id||null,p_unit:data.unit,p_name:data.name,p_category:data.category||"",p_price:data.price,p_active:data.active!==false,p_variant:data.variant||""});
    } else if(action==="config.coach.save"){
      name="win_config_coach_save";
      Object.assign(params,{p_id:data.id||null,p_name:data.name,p_win_pct:data.winPct,p_active:data.active!==false});
    } else if(action==="config.price.set"){
      name="win_config_price_set";
      Object.assign(params,{p_code:data.code,p_duration:data.duration,p_cash:data.cash,p_transfer:data.transfer,p_valid_from:data.validFrom});
    } else if(action==="config.price.cancel"){
      name="win_config_price_cancel";Object.assign(params,{p_code:data.code,p_duration:data.duration,p_valid_from:data.validFrom});
    }
    else if(action==="bar.customers") name="win_bar_customers";
    else if(action==="bar.customer.create"){name="win_bar_customer_create";params.p_name=data.name;}
    else if(action==="bar.courts"){name="win_bar_court_choices";params.p_day=data.date;}
    else if(action==="bar.court.pending"){name="win_bar_court_pending";params.p_court=data.court;params.p_day=data.date;params.p_start=data.start;}
    else if(action==="bar.court.day"){name="win_bar_court_day_pending";params.p_day=data.date;}
    else if(action==="bar.pending") name="win_bar_pending";
    else if(action==="bar.request.status"){
      name="win_bar_request_status";Object.assign(params,{p_request_id:data.requestId,p_kind:data.kind,p_payload:data.payload||{}});
    }
    else if(action==="bar.order.place"){
      if(data.destination==="ACCOUNT"){name="win_bar_private_place";params.p=data;}else{
      name="win_bar_order_place";
      Object.assign(params,{p_request_id:data.requestId,p_items:data.items,p_destination:data.destination,
        p_customer_id:data.customerId||null,p_booking_id:data.bookingId||null,p_court:data.court||null,
        p_court_date:data.courtDate||null,p_court_start:data.courtStart||null,p_note:data.note||"",
        p_method:data.method||null,p_client_unknown:data.clientUnknown===true});}
    }
    else if(action==="bar.order.pay"){
      name="win_bar_order_pay";
      Object.assign(params,{p_request_id:data.requestId,p_order_id:data.orderId,p_amount:data.amount,p_method:data.method});
    }
    else if(action==="bar.products") name="win_bar_products_list";
    else if(action==="bar.product.save"){
      name="win_bar_product_save";
      Object.assign(params,{p_product_id:data.id||null,p_name:data.name,p_variant:data.variant||"",p_category:data.category,p_price:data.salePrice??null,p_cost:data.unitCost??null,p_barcode:data.barcode||null,p_active:data.active??true});
    }
    else if(action==="cash.state") name="win_cash_state";
    else if(action==="imported.snapshot") name="win_imported_snapshot";
    else if(action==="cash.open"){name="win_cash_open";params.p_amount=data.amount;}
    else if(action==="cash.entry"){
      name="win_cash_entry";
      Object.assign(params,{p_request_id:data.requestId,p_shift_id:data.shiftId,p_kind:data.kind,p_unit:data.unit,p_method:data.method,p_amount:data.amount,p_note:data.note||""});
    } else if(action==="cash.close"){
      name="win_cash_close";Object.assign(params,{p_shift_id:data.shiftId,p_counted:data.counted,p_note:data.note||""});
    } else throw new Error("DEMO_ACTION_UNAVAILABLE");

 return {name,params}
}
