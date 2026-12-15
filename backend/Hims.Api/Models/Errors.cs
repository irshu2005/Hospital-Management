namespace Hims.Api.Models;

/// <summary>Business errors thrown by services; the API maps each to a ProblemDetails status code.</summary>
public abstract class AppException(string message, string code) : Exception(message)
{
    public string Code { get; } = code;
    public abstract int StatusCode { get; }
}

public class NotFoundException(string entity) : AppException($"{entity} not found.", "NOT_FOUND")
{
    public override int StatusCode => 404;
}

public class ConflictException(string message, string code = "CONFLICT") : AppException(message, code)
{
    public override int StatusCode => 409;
}

public class ForbiddenException(string message) : AppException(message, "FORBIDDEN")
{
    public override int StatusCode => 403;
}

public class BadRequestException(string message, string code = "BAD_REQUEST") : AppException(message, code)
{
    public override int StatusCode => 400;
}

/// <summary>Request is valid but violates a business rule (e.g. discharge with dues).</summary>
public class BusinessRuleException(string message, string code) : AppException(message, code)
{
    public override int StatusCode => 422;
}
