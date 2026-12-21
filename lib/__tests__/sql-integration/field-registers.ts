import assert from 'node:assert/strict';
import { VALID_PNG_SIG, runInRollbackWithMigrations, setAuthUid, type SqlIntegrationContext } from './context.ts';

export async function checkRegisters({ db, orgId, adminId, mgr1Id, assignedUserId }: SqlIntegrationContext) {
  await runInRollbackWithMigrations(db, async () => {
    await setAuthUid(db, adminId);
    await db.exec('set local role authenticated');
    const meter = await db.query<{source_id:string}>(`insert into well_meters
      select id,organization_id,location_id,10,'07:00' from nwrb_sources
      where organization_id=$1 and lower(source_name)='bar well 1' returning source_id`, [orgId]);
    const source = meter.rows[0].source_id;
    const add = async (day:string, value:number|null) => {
      const res = await db.query<{id:string}>(`insert into daily_activities
        (organization_id,logged_by,activity_date,activity_type,site_or_well,details,status)
        values ($1,$2,$3,'pump_monitoring','BAR Well 1',$4::jsonb,'submitted') returning id`,
        [orgId,adminId,day,JSON.stringify({totalizerReading:value,meterMultiplier:10})]);
      return res.rows[0].id;
    };
    const start = await add('2024-01-31',12450);
    const end = await add('2024-02-29',12485);
    await add('2024-02-29',null);
    await db.exec('savepoint duplicate');
    await assert.rejects(add('2024-02-29',12486), /already recorded/);
    await db.exec('rollback to duplicate');
    assert.equal((await db.query("select 1 from nwrb_monthly_readings where source_id=$1 and reading_year=2024 and reading_month=2",[source])).rows.length,0);
    await setAuthUid(db,mgr1Id);
    await db.query("update daily_activities set status='verified',verified_at=now(),verified_by=$1 where id in ($2,$3)",[mgr1Id,start,end]);
    const monthly = async () => (await db.query<{volume:number}>(`select consumption_m3::int as volume from nwrb_monthly_readings
      where source_id=$1 and reading_year=2024 and reading_month=2 and data_source='well_auto'`,[source])).rows[0]?.volume;
    assert.equal(await monthly(),350);
    await setAuthUid(db,assignedUserId);
    assert.equal((await db.query("update well_daily_readings set register_value=12490, correction_reason='test' where activity_id=$1 returning *",[end])).rows.length,0);
    await setAuthUid(db,mgr1Id);
    await db.query("update well_daily_readings set register_value=12489, correction_reason='photo' where activity_id=$1",[end]);
    assert.equal(await monthly(),390);
    const intervals = await db.query("select volume_m3::int as volume from well_production_intervals where source_id=$1 and reading_date='2024-02-29'",[source]);
    assert.deepEqual(intervals.rows,[{volume:390}]);
    await setAuthUid(db,adminId);
    await db.query(`insert into nwrb_quarterly_submissions (organization_id,source_id,report_year,period_key,
      period_start,period_end,status,prepared_by_name,submitted_by_name,prepared_signature_data,
      submitted_signature_data,include_digital_signatures)
      values ($1,$2,2024,'Q1','2024-01-01','2024-03-31','submitted','Operator','Reviewer',$3,$3,true)`,[orgId,source,VALID_PNG_SIG]);
    await db.query("update well_daily_readings set register_value=12490, correction_reason='rechecked' where activity_id=$1",[end]);
    assert.equal(await monthly(),390);
    await db.query("update nwrb_quarterly_submissions set status='draft' where source_id=$1 and report_year=2024",[source]);
    assert.equal(await monthly(),400);
    await db.query("insert into nwrb_meter_replacements(organization_id,source_id,date_replaced) values ($1,$2,'2024-02-11')",[orgId,source]);
    assert.equal(await monthly(),undefined);
    await db.query("delete from nwrb_meter_replacements where source_id=$1 and date_replaced='2024-02-11'",[source]);
    assert.equal(await monthly(),400);
    await db.exec('savepoint lower_value');
    await assert.rejects(add('2024-03-01',1),/Explain the lower/);
    await db.exec('rollback to lower_value');
    await setAuthUid(db,adminId);
    const gen = (await db.query<{id:string}>("insert into gensets(organization_id,control_no,status) values($1,'REG-TEST','standby_yard') returning id",[orgId])).rows[0].id;
    const log = async (kind:string, details:object, hour:number) => db.query(`insert into daily_activities
      (organization_id,logged_by,activity_date,activity_type,site_or_well,details,status,genset_id,completed_at)
      values ($1,$2,current_date,$3,'BAR Well 1',$4::jsonb,'submitted',$5,current_date+make_interval(hours=>$6))`,
      [orgId,adminId,kind,JSON.stringify(details),gen,hour]);
    await log('genset_monitoring',{gensetFuelUnit:'L',gensetInitialFuel:20,gensetFinalFuel:19.5},1);
    await log('genset_fuel_refill',{fuelType:'Diesel',fuelSource:'Direct Purchase',litersAdded:10},2);
    const balance = async () => (await db.query("select closing::float,unit,additions_l::float from genset_tank_balances where genset_id=$1",[gen])).rows[0];
    assert.deepEqual(await balance(),{closing:19.5,unit:'L',additions_l:10});
    await log('genset_monitoring',{gensetFuelUnit:'%',gensetInitialFuel:90,gensetFinalFuel:85},3);
    assert.deepEqual(await balance(),{closing:85,unit:'%',additions_l:0});
  });
}
