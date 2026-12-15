using Hims.Api.Data;
using Hims.Api.Services;

namespace Hims.Api;

public static class DependencyInjection
{
    public static IServiceCollection AddHimsServices(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<MongoOptions>(config.GetSection("Mongo"));
        services.Configure<HospitalOptions>(config.GetSection("Hospital"));
        services.Configure<SeedOptions>(config.GetSection("Seed"));

        services.AddSingleton<MongoContext>();
        services.AddSingleton<IndexInitializer>();
        services.AddScoped<Lookups>();
        services.AddScoped<AuditService>();
        services.AddScoped<CounterService>();
        services.AddScoped<AuthService>();
        services.AddScoped<DoctorService>();
        services.AddScoped<PatientService>();
        services.AddScoped<AppointmentService>();
        services.AddScoped<WardBedService>();
        services.AddScoped<BillingService>();
        services.AddScoped<AdmissionService>();
        services.AddScoped<DashboardService>();
        services.AddScoped<Seeder>();
        return services;
    }
}
